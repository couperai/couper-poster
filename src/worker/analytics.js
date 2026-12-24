'use strict';
// Latest metrics per post, basic derived numbers, follower growth (Community). Advanced insights live in the Pro add-on.
const cfg = require('../config');
const { db, J } = require('../db');

const n = v => (v == null || isNaN(v) ? null : Number(v));
const avg = a => { const x = a.filter(v => v != null && !isNaN(v)); return x.length ? x.reduce((s, v) => s + v, 0) / x.length : null; };
const r1 = v => (v == null ? null : Math.round(v * 10) / 10);

// Basic derived numbers (Community). The Pro add-on extends this with hook score and drop-off second.
function derive(m, durationSec) {
  const dur = n(m.duration_sec) || n(durationSec);
  const views = n(m.views);
  const eng = ['likes', 'comments', 'shares', 'saves'].reduce((s, k) => s + (n(m[k]) || 0), 0);
  const retention = m.avg_view_pct != null ? n(m.avg_view_pct) : (m.avg_watch_sec != null && dur ? Math.min(100, (m.avg_watch_sec / dur) * 100) : null);
  const base = {
    retention_pct: r1(retention), engagement: eng,
    engagement_rate_pct: views ? r1((eng / views) * 100) : null,
    share_rate_pct: views && m.shares != null ? r1((m.shares / views) * 100) : null,
    duration_sec: dur,
  };
  for (const fn of require('../plugins').hooks.derive) { try { Object.assign(base, fn(m, dur, base) || {}); } catch { /* ignore */ } }
  return base;
}

// latest snapshot per posted target
function latestRows({ days = 30, account } = {}) {
  const since = Date.now() - days * 86400000;
  const acc = account ? ' AND p.account=?' : '';
  return db.prepare(`
    SELECT t.id target_id, t.platform, t.remote_id, t.permalink, t.posted_at, p.id post_id, p.ext_id, p.type, p.topic, p.niche, p.caption, p.duration_sec,
      (SELECT metrics FROM stats s WHERE s.target_id=t.id ORDER BY collected_at DESC LIMIT 1) metrics,
      (SELECT collected_at FROM stats s WHERE s.target_id=t.id ORDER BY collected_at DESC LIMIT 1) collected_at
    FROM targets t JOIN posts p ON p.id=t.post_id
    WHERE t.status='posted' AND t.posted_at>=?${acc} ORDER BY t.posted_at DESC`).all(...(account ? [since, account] : [since]))
    .map(r => { const m = J(r.metrics, {}); delete m.raw; return { ...r, metrics: m, derived: derive(m, r.duration_sec) }; });
}

function hourOf(ts) { return Number(new Date(ts).toLocaleString('en-US', { timeZone: cfg.tz, hour: '2-digit', hour12: false })) % 24; }

// Default posting slots; the Pro add-on replaces this with slots learned from your stats.
function bestSlots() {
  const p = require('../plugins').hooks.bestSlots;
  if (p) { try { return p(); } catch { /* fall back */ } }
  return { instagram: ['19:00', '21:00', '13:00'], facebook: ['20:00', '18:00', '13:00'], youtube: ['18:00', '20:00', '12:00'] };
}

function followerGrowth(days = 60, account) {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  if (account) return db.prepare('SELECT day, platform, followers FROM account_stats_ws WHERE account=? AND day>=? ORDER BY day').all(account, since);
  return db.prepare('SELECT day, platform, followers FROM account_stats WHERE day>=? ORDER BY day').all(since);
}

module.exports = { derive, latestRows, bestSlots, followerGrowth, hourOf, n, avg, r1 };
