#!/usr/bin/env node
'use strict';
/*
 * YouTube refresh token helper (run on the server):  npm run yt-auth
 * Needs a Google OAuth client of type "Desktop app". Works on a headless VPS:
 * open the printed link on your PC, allow access, the browser then tries to open http://127.0.0.1:...
 * (page won't load – that's fine). Copy that full address from the address bar and paste it here.
 * IMPORTANT: set the OAuth consent screen to "In production" – in "Testing" Google expires refresh tokens after 7 days.
 */
const crypto = require('crypto');
require('dotenv').config({ path: require('./_env').ENV });
const { setEnv, ask } = require('./_env');

const SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.force-ssl',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
];

(async () => {
  const clientId = process.env.GOOGLE_CLIENT_ID || await ask('GOOGLE_CLIENT_ID: ');
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || await ask('GOOGLE_CLIENT_SECRET: ', { hidden: true });
  const redirect = 'http://127.0.0.1:8765';
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const state = crypto.randomBytes(12).toString('hex');
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '),
    access_type: 'offline', prompt: 'consent', code_challenge: challenge, code_challenge_method: 'S256', state,
  });
  console.log('\n1) Ye link apne PC ke browser mein kholo aur YouTube channel wala Google account chuno:\n\n' + url + '\n');
  console.log('2) Allow ke baad browser "127.0.0.1 refused to connect" dikhayega – address bar ka poora link copy karo.\n');
  const back = await ask('3) Wo poora link yahan paste karo: ');
  const u = new URL(back);
  if (u.searchParams.get('state') !== state) throw new Error('state mismatch – please run again');
  const code = u.searchParams.get('code');
  if (!code) throw new Error('no ?code= in the pasted link');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier }),
  });
  const b = await r.json();
  if (!r.ok || !b.refresh_token) throw new Error(b.error_description || b.error || 'no refresh_token returned (remove app access at myaccount.google.com/permissions and retry)');
  const ch = await (await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { Authorization: 'Bearer ' + b.access_token } })).json();
  setEnv({ GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, YT_REFRESH_TOKEN: b.refresh_token });
  console.log(`\n✓ Refresh token saved to .env for channel: ${(ch.items && ch.items[0] && ch.items[0].snippet.title) || '(unknown)'}`);
  console.log('Restart: sudo systemctl restart couper-poster');
})().catch(e => { console.error('✗', e.message); process.exit(1); });
