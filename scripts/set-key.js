#!/usr/bin/env node
'use strict';
/*
 * Put one secret into .env without it ever appearing in chat or shell history:
 *   node scripts/set-key.js BLUESKY_APP_PASSWORD
 * Only known Couper Poster keys are allowed.
 */
const { setEnv, ask } = require('./_env');
const ALLOWED = ['BLUESKY_HANDLE', 'BLUESKY_APP_PASSWORD', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'TELEGRAM_CHANNEL_BOT_TOKEN', 'TELEGRAM_CHANNEL_ID',
  'REDDIT_DEFAULT_SUBREDDIT', 'GBP_DEFAULT_CTA_URL', 'PINTEREST_DEFAULT_LINK', 'GEMINI_API_KEY', 'OPENAI_API_KEY', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'ALERT_EMAIL_TO',
  'THREADS_APP_SECRET', 'LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET', 'PINTEREST_CLIENT_ID', 'PINTEREST_CLIENT_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'DEFAULT_PLATFORMS', 'ASSIST_PLATFORMS'];
(async () => {
  const k = process.argv[2];
  if (!ALLOWED.includes(k)) { console.error('Allowed keys:\n  ' + ALLOWED.join('\n  ')); process.exit(1); }
  const secret = /PASS|TOKEN|SECRET|KEY/.test(k);
  const v = await ask(`${k}${secret ? ' (hidden)' : ''}: `, { hidden: secret });
  if (!v) { console.error('empty – nothing saved'); process.exit(1); }
  setEnv({ [k]: v });
  console.log(`✓ ${k} saved to .env. Restart: sudo systemctl restart couper-poster`);
})();
