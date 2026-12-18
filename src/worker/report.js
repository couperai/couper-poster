'use strict';
// Morning report (email / Telegram / webhook) – yesterday's posts, failures, followers (+ Pro sections).
const cfg = require('../config');
const { db, J } = require('../db');
const analytics = require('./analytics');
const alerts = require('./alerts');
const { localDate } = require('./importer');
const plugins = require('../plugins');

function build() {
  const end = new Date(); end.setHours(0, 0, 0, 0);
  const start = end.getTime() - 86400000;
  const day = localDate(new Date(start));
  const rows = analytics.latestRows({ days: 3 }).filter(r => r.posted_at >= start && r.posted_at < end.getTime());
  const failed = db.prepare(`SELECT p.ext_id, t.platform, t.error FROM targets t JOIN posts p ON p.id=t.post_id WHERE t.status='failed' AND p.scheduled_at>=? AND p.scheduled_at<?`).all(start, end.getTime());
  const pending = db.prepare(`SELECT COUNT(*) c FROM posts WHERE status='pending_approval' AND scheduled_at>=?`).get(Date.now()).c;
  const fol = db.prepare('SELECT platform, followers FROM account_stats WHERE day=?').all(localDate());
  const folPrev = db.prepare('SELECT platform, followers FROM account_stats WHERE day=?').all(day);

  const L = [];
  L.push(`📅 ${day} – ${rows.length} post live`);
  for (const r of rows.sort((a, b) => (b.metrics.views || 0) - (a.metrics.views || 0))) {
    const m = r.metrics, d = r.derived;
    L.push(`• ${r.ext_id || r.post_id} [${r.platform}] 👁 ${m.views ?? '-'} | ❤ ${m.likes ?? '-'} 💬 ${m.comments ?? '-'} ↗ ${m.shares ?? '-'} | skip3s ${m.skip_rate_3s ?? '-'}%${d.hook_score != null ? ` | hook ${d.hook_score}` : ''} | ret ${d.retention_pct ?? '-'}%`);
  }
  if (failed.length) { L.push('', '❌ Fail:'); failed.forEach(f => L.push(`• ${f.ext_id} [${f.platform}]: ${String(f.error).slice(0, 160)}`)); }
  if (fol.length) {
    L.push('', '👥 Followers:');
    fol.forEach(f => { const p = folPrev.find(x => x.platform === f.platform); L.push(`• ${f.platform}: ${f.followers}${p && p.followers != null ? ` (${f.followers - p.followers >= 0 ? '+' : ''}${f.followers - p.followers})` : ''}`); });
  }
  if (pending) L.push('', `⏳ ${pending} aane wali post approval ka wait kar rahi hain: ${cfg.baseUrl}`);
  for (const fn of plugins.hooks.reportSections) { try { const extra = fn() || []; if (extra.length) L.push('', ...extra); } catch { /* plugin section failed */ } }
  return { day, text: L.join('\n') };
}

async function sendMorning() {
  const r = build();
  await alerts.send(`Roz ki report – ${r.day}`, r.text, { level: 'info' });
  return r;
}

module.exports = { build, sendMorning };
