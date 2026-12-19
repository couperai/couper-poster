'use strict';
// Unified comment inbox + keyword auto-reply (e.g. "DUKAAN" -> link). Only top-level comments trigger rules (no loops).
const cfg = require('../config');
const log = require('../log');
const { db, now, event, kvGet, kvSet } = require('../db');
const plugins = require('../plugins');
const { platforms } = require('../platforms');

function matches(rule, text) {
  const t = String(text || '').trim();
  if (rule.match === 'exact') return t.toLowerCase() === rule.keyword.toLowerCase();
  if (rule.match === 'regex') { try { return new RegExp(rule.keyword, 'i').test(t); } catch { return false; } }
  return t.toLowerCase().includes(rule.keyword.toLowerCase());
}

async function ownNames() {
  const cache = kvGet('own_names', null);
  if (cache && cache.at > now() - 86400000) return cache.names;
  const names = [];
  for (const p of Object.keys(platforms)) {
    if (!cfg.has[p] || platforms[p].assist) continue;
    try { const a = await platforms[p].account(); if (a.username) names.push(a.username); if (a.name) names.push(a.name); } catch { /* ignore */ }
  }
  kvSet('own_names', { at: now(), names });
  return names;
}

async function sync({ days = 14 } = {}) {
  const targets = db.prepare(`SELECT t.id, t.platform, t.remote_id FROM targets t JOIN posts p ON p.id=t.post_id
    WHERE t.status='posted' AND t.remote_id IS NOT NULL AND t.posted_at>=? AND p.type!='story'`).all(now() - days * 86400000);
  const mine = (await ownNames()).map(s => s.toLowerCase());
  const rules = db.prepare("SELECT * FROM rules WHERE active=1 AND channel IN ('comment','both')").all();
  let fresh = 0, replied = 0;
  for (const t of targets) {
    if (!cfg.has[t.platform] || !platforms[t.platform] || !platforms[t.platform].comments) continue;
    let list;
    try { list = await platforms[t.platform].comments(t.remote_id); }
    catch (e) { log.warn(`comments ${t.platform} ${t.remote_id}:`, e.message); continue; }
    for (const c of list) fresh += await handle(t.platform, c, t, { mine, rules }) ? 1 : 0;
  }
  // account-level feeds: Google Business Profile reviews
  for (const p of Object.keys(platforms)) {
    if (!cfg.has[p] || !platforms[p].accountComments) continue;
    let list;
    try { list = await platforms[p].accountComments(); }
    catch (e) { log.warn(`reviews ${p}:`, e.message); continue; }
    for (const c of list) fresh += await handle(p, c, { id: null, remote_id: c.media_remote_id || 'account', platform: p }, { mine, rules }) ? 1 : 0;
  }
  replied = stats.replied; stats.replied = 0;
  if (fresh) event('info', 'inbox', `${fresh} new comments/reviews, ${replied} auto-replied`);
  return { fresh, replied };
}

const stats = { replied: 0 };
async function handle(platform, c, t, { mine, rules }) {
  const ins = db.prepare(`INSERT OR IGNORE INTO comments(platform,remote_id,media_remote_id,target_id,parent_remote_id,author,text,created_at,replied)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(platform, c.remote_id, t.remote_id, t.id, c.parent_remote_id, c.author, c.text, c.created_at || now(), c.already_replied ? 1 : 0);
  if (!ins.changes) return false;
  if (c.already_replied) return true;
  const own = c.author && mine.includes(String(c.author).toLowerCase());
  if (own) { db.prepare('UPDATE comments SET replied=1 WHERE platform=? AND remote_id=?').run(platform, c.remote_id); return true; }
  if (c.parent_remote_id || !cfg.postingEnabled) return true;
  if (cfg.hideAbusive && isAbusive(c.text) && platforms[platform].hideComment) {
    try { await platforms[platform].hideComment(c.remote_id, true); db.prepare('UPDATE comments SET hidden=1, replied=1 WHERE platform=? AND remote_id=?').run(platform, c.remote_id); event('info', 'inbox', `hid abusive comment on ${platform}`); }
    catch (e) { log.warn('hide failed:', e.message); }
    return true;
  }
  const rule = cfg.autoReplyEnabled && platform !== 'gbp' ? rules.find(r => r.platforms.split(',').includes(platform) && matches(r, c.text)) : null;
  try {
    if (rule) { await replyTo(platform, c.remote_id, rule.reply_text, rule.id); stats.replied++; }
    // Pro add-on: AI replies (comments + Google reviews), comment → DM funnel, etc.
    for (const fn of plugins.hooks.onComment) { if (await fn({ comment: c, target: t, rule, platform, replyTo, platforms })) { stats.replied++; break; } }
  } catch (e) { event('warn', 'inbox', `auto-reply failed on ${platform}: ${log.scrub(e.message)}`); }
  return true;
}

// very small Hindi/English abuse list; extend in your fork if needed
const ABUSE_RE = /\b(madarchod|behenchod|bhenchod|chutiya|chutiye|bhosdi|bhosdike|randi|harami|gandu|kutta kamina|fuck|bitch|bastard)\b/i;
const isAbusive = t => ABUSE_RE.test(String(t || ''));

async function replyTo(platform, remoteId, text, ruleId = null) {
  const row = db.prepare('SELECT media_remote_id FROM comments WHERE platform=? AND remote_id=?').get(platform, remoteId) || {};
  const r = await platforms[platform].reply(remoteId, text, { media_remote_id: row.media_remote_id });
  db.prepare('UPDATE comments SET replied=1, reply_text=?, reply_rule_id=?, replied_at=? WHERE platform=? AND remote_id=?').run(text, ruleId, now(), platform, remoteId);
  if (ruleId) db.prepare('UPDATE rules SET hits=hits+1 WHERE id=?').run(ruleId);
  // remember our own reply so it is not treated as a new comment
  const id = r && (r.id || (r.snippet && r.id));
  if (id) db.prepare(`INSERT OR IGNORE INTO comments(platform,remote_id,parent_remote_id,author,text,created_at,replied) VALUES(?,?,?,?,?,?,1)`).run(platform, id, remoteId, '(you)', text, now());
  return r;
}

module.exports = { sync, replyTo, matches, isAbusive };
