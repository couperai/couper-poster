#!/usr/bin/env node
'use strict';
/*
 * Pinterest helper (run on the server):  node scripts/pinterest-auth.js
 * Needs a Pinterest BUSINESS account + an app at developers.pinterest.com. Add redirect URI: <BASE_URL>/oauth/callback
 * Trial access = pins private (sandbox). For public pins, request Standard access in the app page.
 */
require('dotenv').config({ path: require('./_env').ENV });
const { setEnv, ask } = require('./_env');
const { pasteFlow } = require('./_oauth');

(async () => {
  const clientId = process.env.PINTEREST_CLIENT_ID || await ask('PINTEREST_CLIENT_ID (App ID): ');
  const clientSecret = process.env.PINTEREST_CLIENT_SECRET || await ask('PINTEREST_CLIENT_SECRET: ', { hidden: true });
  const redirect = (process.env.BASE_URL || 'http://localhost:3200').replace(/\/$/, '') + '/oauth/callback';
  const code = await pasteFlow({ authUrl: 'https://www.pinterest.com/oauth/', params: { client_id: clientId, scope: 'boards:read,boards:write,pins:read,pins:write,user_accounts:read' }, redirect });
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const r = await fetch('https://api.pinterest.com/v5/oauth/token', { method: 'POST', headers: { Authorization: 'Basic ' + basic, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect, continuous_refresh: 'true' }) });
  const b = await r.json();
  if (!r.ok || !b.refresh_token) throw new Error(b.message || 'no refresh_token');
  const boards = await (await fetch('https://api.pinterest.com/v5/boards?page_size=100', { headers: { Authorization: 'Bearer ' + b.access_token } })).json();
  const items = boards.items || [];
  if (!items.length) throw new Error('no boards – create one board on Pinterest first');
  items.forEach((x, i) => console.log(`${i + 1}) ${x.name}`));
  const pick = items.length === 1 ? items[0] : items[Number(await ask('Default board? number: ')) - 1];
  setEnv({ PINTEREST_CLIENT_ID: clientId, PINTEREST_CLIENT_SECRET: clientSecret, PINTEREST_REFRESH_TOKEN: b.refresh_token, PINTEREST_BOARD_ID: pick.id });
  console.log(`\n✓ Pinterest connected, default board: ${pick.name}\nRestart: sudo systemctl restart couper-poster`);
})().catch(e => { console.error('✗', e.message); process.exit(1); });
