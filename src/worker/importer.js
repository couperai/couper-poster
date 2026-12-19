'use strict';
// Reads schedule/YYYY-MM-DD.json from the media repo and upserts posts. See docs/SCHEDULE_FORMAT.md
const fs = require('fs');
const path = require('path');
const cfg = require('../config');
const log = require('../log');
const { upsertPost, event, db } = require('../db');

const GRACE_MS = 60 * 60 * 1000; // items more than 1h in the past are never auto-created (avoids surprise old posts)

function localDate(d = new Date()) { return d.toLocaleDateString('en-CA', { timeZone: cfg.tz }); }

// "2026-12-15" + "17:30" in cfg.tz -> unix ms
function toEpoch(date, time) {
  const [h, m] = String(time || '09:00').split(':').map(Number);
  const guess = Date.UTC(...date.split('-').map((v, i) => (i === 1 ? +v - 1 : +v)), h, m);
  // find the tz offset at that moment
  const asTz = new Date(new Date(guess).toLocaleString('en-US', { timeZone: cfg.tz }));
  const asUtc = new Date(new Date(guess).toLocaleString('en-US', { timeZone: 'UTC' }));
  return guess - (asTz - asUtc);
}

function absUrl(u) {
  if (!u) return null;
  if (/^https?:\/\//i.test(u)) return u;
  if (!cfg.mediaRawBase) return u;
  return cfg.mediaRawBase.replace(/\/$/, '') + '/' + u.replace(/^\//, '');
}

// per-platform overrides for the newer platforms: "linkedin": "caption text" or { caption, title, ... }
function extraOptions(item) {
  const out = {};
  for (const p of ['linkedin', 'gbp', 'pinterest', 'threads', 'bluesky', 'telegram', 'reddit', 'quora']) {
    const v = item[p];
    if (typeof v === 'string') out[p] = { caption: v };
    else if (v && typeof v === 'object' && !Array.isArray(v)) out[p] = v;
  }
  return out;
}

function normalise(item, fileDate) {
  const date = item.date || fileDate;
  const scheduled_at = item.at ? Date.parse(item.at) : toEpoch(date, item.time);
  const ig = item.instagram || item.ig_options || (typeof item.ig === 'object' ? item.ig : {}) || {};
  const fb = item.facebook || (typeof item.fb === 'object' ? item.fb : {}) || {};
  const yt = { ...(item.youtube || (typeof item.yt === 'object' ? item.yt : {}) || {}) };
  if (typeof item.ig === 'string') ig.caption = item.ig;
  if (item.yt_title) yt.title = item.yt_title;
  if (item.yt_desc) yt.description = item.yt_desc;
  if (item.yt_tags) yt.tags = item.yt_tags;
  if (yt.publish_at && !/T/.test(yt.publish_at)) yt.publish_at = new Date(toEpoch(date, yt.publish_at)).toISOString();
  return {
    ext_id: String(item.id || `${date}_${item.time}`),
    type: item.type || 'reel',
    scheduled_at,
    video_url: absUrl(item.video || item.video_url),
    cover_url: absUrl(item.cover || item.thumb || item.cover_url),
    images: (item.images || []).map(absUrl),
    caption: item.caption || ig.caption || '',
    platforms: item.platforms,
    topic: item.topic != null ? String(item.topic) : null,
    niche: item.niche || null,
    duration_sec: item.duration || null,
    options: { instagram: ig, facebook: fb, youtube: yt, ...extraOptions(item) },
  };
}

function parseFile(file) {
  const fileDate = path.basename(file, '.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const items = Array.isArray(raw) ? raw : raw.posts || [];
  const date = (!Array.isArray(raw) && raw.date) || fileDate;
  const hooks = require('../plugins').hooks.importItem;
  const KNOWN = ['reel', 'short', 'long', 'post', 'carousel', 'story', 'text'];
  return items.filter(i => !i.skip)
    .filter(i => !hooks.some(fn => { try { return fn(i, date); } catch (e) { event('error', 'import', `plugin item ${i.id}: ${e.message}`); return true; } }))
    .filter(i => { if (i.type && !KNOWN.includes(i.type)) { event('warn', 'import', `${i.id}: type "${i.type}" needs the Pro add-on – skipped`); return false; } return true; })
    .map(i => normalise(i, date));
}

function importSchedules(repoDir) {
  const dir = path.join(repoDir, 'schedule');
  if (!fs.existsSync(dir)) return { files: 0, created: 0, updated: 0 };
  const today = localDate();
  const yesterday = localDate(new Date(Date.now() - 86400000));
  const files = fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) && f.slice(0, 10) >= yesterday);
  let created = 0, updated = 0;
  for (const f of files) {
    let posts;
    try { posts = parseFile(path.join(dir, f)); }
    catch (e) { event('error', 'import', `schedule/${f} invalid JSON: ${e.message}`); continue; }
    for (const p of posts) {
      const exists = db.prepare('SELECT id FROM posts WHERE ext_id=?').get(p.ext_id);
      if (!exists && p.scheduled_at < Date.now() - GRACE_MS) continue; // too old, skip silently
      if (p.type !== 'text' && !p.video_url && !p.images.length && !p.cover_url) { event('warn', 'import', `${p.ext_id}: no media, skipped`); continue; }
      if (p.type === 'text') {
        const TEXT_OK = ['linkedin', 'threads', 'bluesky', 'telegram', 'gbp', 'reddit', 'quora', 'facebook'];
        if (!p.platforms || !p.platforms.length) { event('warn', 'import', `${p.ext_id}: text post needs "platforms" – skipped`); continue; }
        p.platforms = p.platforms.filter(x => TEXT_OK.includes(x));
        if (!p.platforms.length) { event('warn', 'import', `${p.ext_id}: text post – none of its platforms take text-only, skipped`); continue; }
      }
      const r = upsertPost(p, { source: 'schedule' });
      if (r.created) { created++; event('info', 'import', `imported ${p.ext_id} for ${new Date(p.scheduled_at).toLocaleString('en-IN', { timeZone: cfg.tz })}`, r.id); }
      else if (r.changed) updated++;
    }
  }
  if (created) log.info(`import: ${created} new, ${updated} updated from ${files.length} file(s) (today ${today})`);
  return { files: files.length, created, updated };
}

module.exports = { importSchedules, parseFile, toEpoch, localDate, normalise };
