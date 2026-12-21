'use strict';
/*
 * Plugin / edition loader. Couper Poster Community runs on its own. If a Pro add-on folder exists
 * (PRO_DIR, default ./pro with an index.js exporting register(ctx)), it is loaded and can add routes,
 * jobs, report sections, MCP tools and dashboard tabs through the hooks below.
 */
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const log = require('./log');

const hooks = {
  derive: [],          // (metrics, durationSec, base) => extra derived fields
  dailyJson: [],       // (json) => void (add fields to the daily stats JSON)
  reportSections: [],  // () => string[] lines for the morning report
  overview: [],        // (overview) => void
  onComment: [],       // async ({ comment, target, rule, platform }) => boolean handled
  importItem: [],      // (rawItem, fileDate) => true if the plugin handled this schedule item
  daily: [],           // async () => void, runs once a day after the morning report
  jobs: [],            // { name, everyMs, fn }
  mcpTools: [],        // (server, { z, safe, svc }) => void
  bestSlots: null,     // () => { instagram: ['19:00', …], … }
  accountCreds: null,
  accountInfo: null,
  scopedMcpTools: [],
  connectedAccounts: null, // (platform) => ['ws:3', …] workspaces with that platform connected (for per-account feeds)  // (server, { z, safe, svc, account, autoPublish }) => register more tools for a workspace key   // (account) => { name, connections } for a workspace key's my_workspace tool  // async (account) => config overrides for that account's tokens, or null if not connected
};
const state = { edition: 'community', pro: null, features: [] };

const PRO_FEATURES = [
  'Advanced stats: hook score, drop-off second, best time / niche / topic ranking',
  'Niche viral tracker + weekly comparison',
  'AI DM inbox + lead capture + CRM webhook',
  'AI comment replies + comment → DM funnel',
  'Strategy, trends & viral reel ideas + monthly report',
  'Hook A/B test (Instagram trial reels)',
  'Evergreen recycle of hit reels',
  'DM → Couper Ai Dukaan shop signup',
];

function load(ctx) {
  const dir = cfg.proDir;
  const entry = path.join(dir, 'index.js');
  if (!fs.existsSync(entry)) { log.info('edition: Community (no Pro add-on found)'); return state; }
  try {
    const pro = require(entry);
    const info = pro.register({ ...ctx, hooks, cfg, root: cfg.ROOT, coreRequire: p => require(path.join(cfg.ROOT, 'src', p)) }) || {};
    state.edition = 'pro'; state.pro = { version: info.version || '?', dir }; state.features = info.features || PRO_FEATURES;
    log.info(`edition: Pro add-on v${state.pro.version} loaded`);
  } catch (e) { log.error('Pro add-on failed to load – running Community edition:', e); }
  return state;
}

module.exports = { hooks, state, load, PRO_FEATURES, isPro: () => state.edition === 'pro' };
