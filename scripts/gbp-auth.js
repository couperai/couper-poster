#!/usr/bin/env node
'use strict';
/*
 * Google Business Profile helper (run on the server):  node scripts/gbp-auth.js
 * Uses the same Google OAuth "Desktop app" client as YouTube. First, in Google Cloud: request GBP API access (free form,
 * ~14 days), then enable "My Business Account Management API", "My Business Business Information API" and
 * "Google My Business API". The Google account you choose must be owner/manager of the Business Profile.
 */
const crypto = require('crypto');
require('dotenv').config({ path: require('./_env').ENV });
const { setEnv, ask } = require('./_env');

(async () => {
  const clientId = process.env.GOOGLE_CLIENT_ID || await ask('GOOGLE_CLIENT_ID: ');
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || await ask('GOOGLE_CLIENT_SECRET: ', { hidden: true });
  const redirect = 'http://127.0.0.1:8765';
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const state = crypto.randomBytes(12).toString('hex');
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: 'https://www.googleapis.com/auth/business.manage',
    access_type: 'offline', prompt: 'consent', code_challenge: challenge, code_challenge_method: 'S256', state,
  });
  console.log('\n1) Ye link PC ke browser mein kholo, Business Profile wala Google account chuno, Allow karo:\n\n' + url + '\n');
  console.log('2) Browser "127.0.0.1 refused to connect" dikhayega – address bar ka poora link copy karo.\n');
  const u = new URL(await ask('3) Wo poora link yahan paste karo: '));
  if (u.searchParams.get('state') !== state) throw new Error('state mismatch – run again');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: u.searchParams.get('code'), client_id: clientId, client_secret: clientSecret, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier }) });
  const b = await r.json();
  if (!r.ok || !b.refresh_token) throw new Error(b.error_description || b.error || 'no refresh_token');
  const H = { Authorization: 'Bearer ' + b.access_token };
  const accs = await (await fetch('https://mybusinessaccountmanagement.googleapis.com/v1/accounts', { headers: H })).json();
  if (accs.error) throw new Error('GBP API: ' + accs.error.message + ' (API access approved + APIs enabled?)');
  const list = [];
  for (const a of accs.accounts || []) {
    const l = await (await fetch(`https://mybusinessbusinessinformation.googleapis.com/v1/${a.name}/locations?readMask=name,title&pageSize=100`, { headers: H })).json();
    for (const x of l.locations || []) list.push({ account: a.name.split('/')[1], location: x.name.split('/')[1], title: x.title });
  }
  if (!list.length) throw new Error('no Business Profile locations found on this Google account');
  list.forEach((x, i) => console.log(`${i + 1}) ${x.title}`));
  const pick = list.length === 1 ? list[0] : list[Number(await ask('Kaunsi profile? number: ')) - 1];
  setEnv({ GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, GBP_REFRESH_TOKEN: b.refresh_token, GBP_ACCOUNT_ID: pick.account, GBP_LOCATION_ID: pick.location });
  console.log(`\n✓ Google Business Profile connected: ${pick.title}\nRestart: sudo systemctl restart couper-poster`);
})().catch(e => { console.error('✗', e.message); process.exit(1); });
