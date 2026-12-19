'use strict';
// Background loops. Each job is guarded so one failure never stops the others.
const cfg = require('../config');
const log = require('../log');
const { kvGet, kvSet, event } = require('../db');
const repo = require('./repo');
const importer = require('./importer');
const publisher = require('./publisher');
const stats = require('./stats');
const inbox = require('./inbox');
const report = require('./report');
const alerts = require('./alerts');
const plugins = require('../plugins');

const running = {};
async function guard(name, fn) {
  if (running[name]) return;
  running[name] = true;
  try { const r = await fn(); kvSet('last_' + name, { at: Date.now(), ok: true, result: r || null }); }
  catch (e) { log.error(`job ${name}:`, e); kvSet('last_' + name, { at: Date.now(), ok: false, error: log.scrub(e.message) }); event('error', name, log.scrub(e.message)); }
  finally { running[name] = false; }
}

async function syncSchedule() {
  if (cfg.has.repo) {
    try { repo.pull(); }
    catch (e) {
      const n = (kvGet('git_fail_count', 0) || 0) + 1; kvSet('git_fail_count', n);
      if (n === 3) await alerts.send('GitHub sync fail', 'Media repo 3 baar se pull nahi ho raha: ' + log.scrub(e.stderr || e.message), { level: 'error' });
      throw e;
    }
    kvSet('git_fail_count', 0);
    return importer.importSchedules(repo.dir());
  }
  return { skipped: 'MEDIA_REPO_SSH not set' };
}

function localHour() { return Number(new Date().toLocaleString('en-US', { timeZone: cfg.tz, hour: '2-digit', hour12: false })) % 24; }

async function daily() {
  const today = importer.localDate();
  if (localHour() < cfg.reportHour || kvGet('daily_done') === today) return;
  kvSet('daily_done', today);
  await stats.collect();
  await stats.pushDaily();
  await report.sendMorning();
  await tokenCare().catch(e => log.warn('token care:', e.message));
  for (const fn of plugins.hooks.daily) { try { await fn(); } catch (e) { log.warn('plugin daily:', e.message); } }
}

// keep long-lived tokens alive + warn before LinkedIn's 60-day token runs out
async function tokenCare() {
  const { platforms } = require('../platforms');
  if (cfg.has.threads) {
    const last = (kvGet('threads_token', null) || {}).at || 0;
    if (Date.now() - last > 7 * 86400000) { await platforms.threads.refreshToken(); event('info', 'token', 'Threads token refreshed'); }
  }
  if (cfg.has.linkedin && cfg.linkedinTokenExpires) {
    const days = Math.floor((cfg.linkedinTokenExpires - Date.now()) / 86400000);
    if (days <= 7) await alerts.send('LinkedIn token jaldi khatam hoga', `${Math.max(days, 0)} din bache hain. Server par chalaiye:\nsudo -u couperposter /usr/bin/node ${cfg.ROOT}/scripts/linkedin-auth.js`, { level: days <= 0 ? 'error' : 'warn' });
  }
}

function start() {
  const every = (ms, name, fn) => { setTimeout(() => guard(name, fn), 5000); return setInterval(() => guard(name, fn), ms); };
  every(cfg.tickMinutes * 60000, 'sync', syncSchedule);
  every(60000, 'publish', publisher.publishDue);
  every(cfg.inboxEveryMinutes * 60000, 'inbox', inbox.sync);
  every(cfg.statsEveryHours * 3600000, 'stats', () => stats.collect());
  every(10 * 60000, 'daily', daily);
  for (const j of plugins.hooks.jobs) every(j.everyMs, j.name, j.fn);
  log.info(`worker started (${plugins.state.edition}) – posting ${cfg.postingEnabled ? 'ENABLED' : 'DRY-RUN'}, auto-approve ${cfg.autoApprove ? 'on' : 'off'}, platforms: ${Object.entries(cfg.has).filter(([, v]) => v).map(([k]) => k).join(', ') || 'none'}`);
}

module.exports = { start, guard, syncSchedule, daily };
