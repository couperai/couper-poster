#!/usr/bin/env node
'use strict';
// Sets dashboard login (bcrypt hash) and a random SESSION_SECRET if missing. Usage: npm run set-password
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
require('dotenv').config({ path: require('./_env').ENV });
const { setEnv, ask } = require('./_env');

(async () => {
  const user = (await ask(`Dashboard username [${process.env.ADMIN_USER || 'admin'}]: `)) || process.env.ADMIN_USER || 'admin';
  const p1 = await ask('New password (min 12 chars): ', { hidden: true });
  if (p1.length < 12) { console.error('Password too short (min 12).'); process.exit(1); }
  const p2 = await ask('Repeat password: ', { hidden: true });
  if (p1 !== p2) { console.error('Passwords do not match.'); process.exit(1); }
  const upd = { ADMIN_USER: user, ADMIN_PASSWORD_HASH: bcrypt.hashSync(p1, 12) };
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) upd.SESSION_SECRET = crypto.randomBytes(48).toString('base64url');
  setEnv(upd);
  console.log('✓ Saved to .env (password stored only as a bcrypt hash). Restart: sudo systemctl restart couper-poster');
})();
