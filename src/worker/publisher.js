'use strict';
// Publishes due posts with retry + backoff + alerts. Resumable per platform (state JSON).
const { execFile } = require('child_process');
const cfg = require('../config');
const { assertPublicUrl } = require('../net');
const log = require('../log');
const { db, now, J, event, getPost, setPostStatus } = require('../db');
const alerts = require('./alerts');
const { platforms } = require('../platforms');

let busy = false;

async function probeDuration(url) {
  try { await assertPublicUrl(url); } catch { return null; }
  return new Promise(resolve => {
    // protocol whitelist: ffprobe must never read local files or other protocols
    execFile('ffprobe', ['-v', 'error', '-protocol_whitelist', 'https,http,tls,tcp', '-show_entries', 'format=duration', '-of', 'csv=p=0', url], { timeout: 60000 }, (err, out) => {
      const d = parseFloat(out); resolve(err || isNaN(d) ? null : d);
    });
  });
}

function finalisePost(postId) {
  const ts = db.prepare('SELECT status FROM targets WHERE post_id=?').all(postId).map(t => t.status);
  if (ts.some(s => ['queued', 'publishing'].includes(s))) return setPostStatus(postId, 'publishing');
  const ok = ts.filter(s => ['posted', 'dry_run', 'manual'].includes(s)).length;
  const bad = ts.filter(s => s === 'failed').length;
  setPostStatus(postId, bad === 0 ? 'done' : ok === 0 ? 'failed' : 'partial');
}

function backoffMinutes(attempt) { return cfg.retryMinutes[Math.min(attempt - 1, cfg.retryMinutes.length - 1)] || 30; }

// A post with an account is published with that account's tokens (Pro add-on), never with the .env account.
async function runTarget(post, t) {
  if (!post.account) return runTargetIn(post, t);
  const { hooks } = require('../plugins');
  let creds = null;
  try { creds = hooks.accountCreds ? await hooks.accountCreds(post.account) : null; } catch (e) { log.warn('account creds:', log.scrub(e.message)); }
  if (!creds) {
    db.prepare('UPDATE targets SET status=?, error=? WHERE id=?').run('skipped', `account ${post.account} is not connected`, t.id);
    return;
  }
  return cfg.withAccount({ ...creds, __account: post.account }, () => runTargetIn(post, t));
}

async function runTargetIn(post, t) {
  const upd = (fields) => {
    const keys = Object.keys(fields);
    db.prepare(`UPDATE targets SET ${keys.map(k => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...fields, id: t.id });
  };
  if (!cfg.has[t.platform]) { upd({ status: 'skipped', error: `${t.platform} not configured in .env` }); return; }
  if (!platforms[t.platform]) { upd({ status: 'skipped', error: `unknown platform ${t.platform}` }); return; }
  if (!cfg.postingEnabled) {
    upd({ status: 'dry_run', error: 'POSTING_ENABLED=false – nothing was published' });
    event('info', 'dry_run', `[DRY-RUN] would publish ${post.ext_id || post.id} → ${t.platform}`, post.id);
    return;
  }
  upd({ status: 'publishing' });
  const state = J(t.state);
  try {
    if (!platforms[t.platform].assist) for (const u of [post.video_url, post.cover_url, ...(post.images || [])].filter(Boolean)) await assertPublicUrl(u);
    const r = await platforms[t.platform].publish(post, state);
    if (!r.done) { upd({ status: 'publishing', state: JSON.stringify(r.state), next_attempt_at: now() + 2 * 60000 }); return; }
    if (r.manual) {
      upd({ status: 'manual', permalink: r.permalink, posted_at: now(), error: 'You post this one yourself (link sent in alert)' });
      event('info', 'assist', `${post.ext_id || post.id} → ${t.platform}: ready text + link sent to you`, post.id);
      return;
    }
    upd({ status: 'posted', remote_id: r.remote_id, permalink: r.permalink, state: JSON.stringify(r.state), posted_at: now(), error: null });
    event('info', 'posted', `${post.ext_id || post.id} → ${t.platform} ✓ ${r.permalink || r.remote_id}`, post.id);
    log.info(`posted ${post.ext_id || post.id} on ${t.platform}: ${r.remote_id}`);
  } catch (e) {
    const quota = e.code === 'quota' || e.code === 'quotaExceeded' || e.code === 'uploadLimitExceeded' || e.subcode === 2207042;
    const attempts = quota ? t.attempts : t.attempts + 1;
    const msg = log.scrub(e.message);
    if (!quota && attempts >= cfg.maxAttempts) {
      upd({ status: 'failed', attempts, error: msg, state: JSON.stringify(state) });
      event('error', 'publish', `${post.ext_id || post.id} → ${t.platform} FAILED after ${attempts} tries: ${msg}`, post.id);
      await alerts.send(`Post fail: ${post.ext_id || post.id} (${t.platform})`, `${attempts} koshish ke baad bhi fail.\nError: ${msg}\nDashboard: ${cfg.baseUrl}/#post-${post.id}`, { level: 'error' });
    } else {
      const wait = quota ? 60 : backoffMinutes(attempts);
      upd({ status: 'queued', attempts, error: msg, state: JSON.stringify(state), next_attempt_at: now() + wait * 60000 });
      event('warn', 'publish', `${post.ext_id || post.id} → ${t.platform} try ${attempts} failed, retry in ${wait} min: ${msg}`, post.id);
    }
  }
}

async function publishDue() {
  if (busy) return { skipped: 'busy' };
  busy = true;
  let n = 0;
  try {
    const due = db.prepare(`SELECT id FROM posts WHERE status IN ('approved','publishing') AND scheduled_at<=? ORDER BY scheduled_at LIMIT 20`).all(now());
    for (const { id } of due) {
      const post = getPost(id);
      if (post.video_url && !post.duration_sec) { const d = await probeDuration(post.video_url); if (d) db.prepare('UPDATE posts SET duration_sec=? WHERE id=?').run(d, id); post.duration_sec = d; }
      const targets = post.targets.filter(t => ['queued', 'publishing'].includes(t.status) && (!t.next_attempt_at || t.next_attempt_at <= now()));
      // Instagram first (strictest processing), then Facebook, then YouTube (slowest upload)
      const order = Object.keys(platforms);
      targets.sort((a, b) => order.indexOf(a.platform) - order.indexOf(b.platform));
      for (const t of targets) { await runTarget(post, t); n++; }
      finalisePost(id);
    }
  } finally { busy = false; }
  return { processed: n };
}

// Manual actions
function retryTarget(targetId) {
  db.prepare(`UPDATE targets SET status='queued', attempts=0, next_attempt_at=NULL, error=NULL WHERE id=? AND status IN ('failed','skipped','dry_run','cancelled')`).run(targetId);
  const t = db.prepare('SELECT post_id FROM targets WHERE id=?').get(targetId);
  if (t) setPostStatus(t.post_id, 'approved');
}

module.exports = { publishDue, retryTarget, probeDuration, finalisePost };
