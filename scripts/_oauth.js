'use strict';
// Shared "paste the redirected link" OAuth flow for headless servers.
const crypto = require('crypto');
const { ask } = require('./_env');

async function pasteFlow({ authUrl, params, redirect }) {
  const state = crypto.randomBytes(12).toString('hex');
  const url = authUrl + '?' + new URLSearchParams({ ...params, redirect_uri: redirect, response_type: 'code', state });
  console.log('\n1) Ye link apne PC ke browser mein kholo aur sahi account se Allow karo:\n\n' + url + '\n');
  console.log('2) Allow ke baad browser ek page par jayega (wo page khali/404 ho sakta hai – theek hai). Address bar ka POORA link copy karo.\n');
  const back = await ask('3) Wo poora link yahan paste karo: ');
  const u = new URL(back);
  if (u.searchParams.get('state') !== state) throw new Error('state mismatch – please run again');
  if (u.searchParams.get('error')) throw new Error(u.searchParams.get('error_description') || u.searchParams.get('error'));
  const code = u.searchParams.get('code');
  if (!code) throw new Error('no ?code= in the pasted link');
  return code;
}
module.exports = { pasteFlow };
