#!/usr/bin/env node
'use strict';
/*
 * Threads helper (run on the server):  node scripts/threads-token.js
 * In your Meta app add the "Threads API" use case (threads_basic, threads_content_publish, threads_manage_replies,
 * threads_read_replies, threads_manage_insights). Generate a user token in the app's Threads "User Token Generator",
 * paste it here (hidden). It is exchanged for a 60-day token; Couper Poster refreshes it automatically every week.
 */
require('dotenv').config({ path: require('./_env').ENV });
const { setEnv, ask } = require('./_env');
(async () => {
  const secret = process.env.THREADS_APP_SECRET || await ask('Threads app secret (Meta app → Threads use case → settings): ', { hidden: true });
  const short = await ask('Threads user token (paste, hidden): ', { hidden: true });
  const r = await fetch('https://graph.threads.net/access_token?' + new URLSearchParams({ grant_type: 'th_exchange_token', client_secret: secret, access_token: short }));
  const b = await r.json();
  const token = b.access_token || short; // already long-lived tokens can't be exchanged again
  const me = await (await fetch('https://graph.threads.net/v1.0/me?' + new URLSearchParams({ fields: 'id,username', access_token: token }))).json();
  if (!me.id) throw new Error((me.error && me.error.message) || 'token not valid');
  setEnv({ THREADS_USER_ID: me.id, THREADS_ACCESS_TOKEN: token });
  console.log(`\n✓ Threads connected as @${me.username}\nRestart: sudo systemctl restart couper-poster`);
})().catch(e => { console.error('✗', e.message); process.exit(1); });
