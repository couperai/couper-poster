#!/usr/bin/env node
'use strict';
/*
 * LinkedIn token helper (run on the server):  node scripts/linkedin-auth.js
 * Needs a LinkedIn developer app (linkedin.com/developers) with the product "Share on LinkedIn" (+ "Sign In with LinkedIn
 * using OpenID Connect"). Add this redirect URL in the app's Auth tab:  <BASE_URL>/oauth/callback
 * Company page: after LinkedIn approves "Community Management API", run with --org to choose your page.
 * Tokens last ~60 days – the morning report warns 7 days before; just run this again.
 */
require('dotenv').config({ path: require('./_env').ENV });
const { setEnv, ask } = require('./_env');
const { pasteFlow } = require('./_oauth');

(async () => {
  const org = process.argv.includes('--org');
  const clientId = process.env.LINKEDIN_CLIENT_ID || await ask('LINKEDIN_CLIENT_ID: ');
  const clientSecret = process.env.LINKEDIN_CLIENT_SECRET || await ask('LINKEDIN_CLIENT_SECRET: ', { hidden: true });
  const redirect = (process.env.BASE_URL || 'http://localhost:3200').replace(/\/$/, '') + '/oauth/callback';
  const scope = ['openid', 'profile', 'w_member_social', ...(org ? ['r_organization_social', 'w_organization_social', 'rw_organization_admin'] : [])].join(' ');
  const code = await pasteFlow({ authUrl: 'https://www.linkedin.com/oauth/v2/authorization', params: { client_id: clientId, scope }, redirect });
  const r = await fetch('https://www.linkedin.com/oauth/v2/accessToken', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirect }) });
  const b = await r.json();
  if (!r.ok || !b.access_token) throw new Error(b.error_description || b.error || 'no access_token');
  const me = await (await fetch('https://api.linkedin.com/v2/userinfo', { headers: { Authorization: 'Bearer ' + b.access_token } })).json();
  let author = `urn:li:person:${me.sub}`;
  if (org) {
    const acl = await (await fetch('https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED', { headers: { Authorization: 'Bearer ' + b.access_token, 'LinkedIn-Version': process.env.LINKEDIN_VERSION || '202610', 'X-Restli-Protocol-Version': '2.0.0' } })).json();
    const orgs = (acl.elements || []).map(e => e.organization);
    if (!orgs.length) throw new Error('no company page where you are ADMINISTRATOR (or Community Management API not approved yet)');
    orgs.forEach((o, i) => console.log(`${i + 1}) ${o}`));
    const pick = orgs.length === 1 ? 0 : Number(await ask('Kaunsa page? number: ')) - 1;
    author = orgs[pick];
  }
  setEnv({ LINKEDIN_CLIENT_ID: clientId, LINKEDIN_CLIENT_SECRET: clientSecret, LINKEDIN_ACCESS_TOKEN: b.access_token, LINKEDIN_TOKEN_EXPIRES: Date.now() + b.expires_in * 1000, LINKEDIN_AUTHOR_URN: author });
  console.log(`\n✓ LinkedIn connected as ${me.name || me.sub} → posting as ${author}. Token valid ~${Math.round(b.expires_in / 86400)} days.`);
  console.log('Restart: sudo systemctl restart couper-poster');
})().catch(e => { console.error('✗', e.message); process.exit(1); });
