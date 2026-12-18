#!/usr/bin/env node
'use strict';
/*
 * Meta token helper (run on the server):  npm run meta-token
 * 1. Paste a short-lived USER token from Graph API Explorer (with pages + instagram permissions).
 * 2. It is exchanged for a long-lived user token, then your Page token is fetched (a Page token from a
 *    long-lived user token does not expire unless you change password / remove the app).
 * 3. FB_PAGE_ID, FB_PAGE_TOKEN and IG_USER_ID are written straight into .env – nothing is printed.
 */
require('dotenv').config({ path: require('./_env').ENV });
const { setEnv, ask } = require('./_env');

const V = process.env.META_GRAPH_VERSION || 'v26.0';
const G = `https://graph.facebook.com/${V}`;

async function get(url) {
  const r = await fetch(url); const b = await r.json();
  if (!r.ok || b.error) throw new Error((b.error && b.error.message) || r.status);
  return b;
}

(async () => {
  const appId = process.env.META_APP_ID || await ask('META_APP_ID: ');
  const appSecret = process.env.META_APP_SECRET || await ask('META_APP_SECRET: ', { hidden: true });
  const short = await ask('Paste short-lived USER access token (hidden): ', { hidden: true });
  const ll = await get(`${G}/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(appId)}&client_secret=${encodeURIComponent(appSecret)}&fb_exchange_token=${encodeURIComponent(short)}`);
  const pages = await get(`${G}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100&access_token=${encodeURIComponent(ll.access_token)}`);
  if (!pages.data || !pages.data.length) throw new Error('No Pages found. Did you tick your Page when granting permissions?');
  console.log('\nPages found:');
  pages.data.forEach((p, i) => console.log(`  [${i}] ${p.name} (page id ${p.id})${p.instagram_business_account ? ` → IG @${p.instagram_business_account.username} (${p.instagram_business_account.id})` : ' → no IG linked'}`));
  const want = process.env.FB_PAGE_ID ? pages.data.findIndex(p => p.id === process.env.FB_PAGE_ID) : -1;
  const idx = want >= 0 ? want : Number(await ask('Which page number? [0]: ') || 0);
  const page = pages.data[idx];
  if (!page) throw new Error('invalid choice');
  const upd = { META_APP_ID: appId, META_APP_SECRET: appSecret, FB_PAGE_ID: page.id, FB_PAGE_TOKEN: page.access_token };
  if (page.instagram_business_account) upd.IG_USER_ID = page.instagram_business_account.id;
  // check expiry of the page token
  const dbg = await get(`${G}/debug_token?input_token=${encodeURIComponent(page.access_token)}&access_token=${encodeURIComponent(appId + '|' + appSecret)}`);
  setEnv(upd);
  const exp = dbg.data && dbg.data.expires_at;
  console.log(`\n✓ Saved FB_PAGE_ID=${page.id}${upd.IG_USER_ID ? `, IG_USER_ID=${upd.IG_USER_ID}` : ''} and the Page token into .env`);
  console.log(`  Token expiry: ${!exp ? 'never' : new Date(exp * 1000).toISOString()}`);
  console.log(`  Scopes: ${(dbg.data && dbg.data.scopes || []).join(', ')}`);
  console.log('Restart: sudo systemctl restart couper-poster');
})().catch(e => { console.error('✗', e.message); process.exit(1); });
