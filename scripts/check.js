#!/usr/bin/env node
'use strict';
// Read-only connection check: npm run check   (posts nothing)
process.env.NO_WORKER = '1';
const cfg = require('../src/config');
const ig = require('../src/platforms/instagram');
const fb = require('../src/platforms/facebook');
const yt = require('../src/platforms/youtube');

(async () => {
  console.log(`Posting: ${cfg.postingEnabled ? 'LIVE' : 'DRY-RUN'} · auto-approve: ${cfg.autoApprove} · TZ: ${cfg.tz} · Graph ${cfg.graphVersion}`);
  const t = async (name, on, fn) => {
    if (!on) return console.log(`– ${name}: not configured`);
    try { console.log(`✓ ${name}:`, JSON.stringify(await fn())); } catch (e) { console.log(`✗ ${name}: ${e.message}`); }
  };
  await t('Instagram account', cfg.has.instagram, () => ig.account());
  await t('Instagram publishing limit', cfg.has.instagram, () => ig.publishingLimit());
  await t('Facebook page', cfg.has.facebook, () => fb.account());
  await t('YouTube channel', cfg.has.youtube, () => yt.account());
  const { platforms, LABELS } = require('../src/platforms');
  for (const k of ['linkedin', 'gbp', 'pinterest', 'threads', 'bluesky', 'telegram']) await t(LABELS[k], cfg.has[k], () => platforms[k].account());
  console.log(`  Reddit/Quora: assist mode ${cfg.assistPlatforms.join(', ') || 'off'} (you post, link comes in alert)`);
  await t('Media repo', cfg.has.repo, async () => { require('../src/worker/repo').pull(); return 'pulled ' + cfg.mediaRepoDir; });
  process.exit(0);
})();
