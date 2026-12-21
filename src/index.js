'use strict';
const express = require('express');
const path = require('path');
const fs = require('fs');
const cfg = require('./config');
const log = require('./log');
const auth = require('./auth');
const api = require('./api/routes');
const scheduler = require('./worker/scheduler');
const plugins = require('./plugins');
const { BRAND, madeBy } = require('./brand');

if (!cfg.sessionSecret || cfg.sessionSecret.length < 32) { log.error('SESSION_SECRET missing or shorter than 32 chars in .env – refusing to start.'); process.exit(1); }
if (!cfg.adminPasswordHash) log.warn('ADMIN_PASSWORD_HASH empty – run: npm run set-password');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback'); // Nginx on same box
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});
app.use((req, res, next) => { res.setHeader('X-Powered-By', madeBy); next(); });
const jsonSmall = express.json({ limit: '2mb', verify: (req, res, buf) => { if (req.path.startsWith('/webhooks/')) req.rawBody = buf; } });
const jsonLarge = express.json({ limit: '12mb' }); // file uploads sent as base64 (e.g. PDFs for a knowledge base) – signed-in API only
app.use((req, res, next) => (/^\/api\/v1\/.+\/(upload|knowledge\/pdf)$/.test(req.path) ? jsonLarge : jsonSmall)(req, res, next));

// Public: uploaded media (random names) so platforms can fetch them; health ping
app.use('/media', express.static(path.join(cfg.dataDir, 'uploads'), { index: false, dotfiles: 'deny', maxAge: '1d' }));
app.get('/ping', (req, res) => res.json({ ok: true }));
// OAuth landing page for the "paste the link" setup scripts (LinkedIn, Pinterest). Processes nothing, stores nothing.
app.get('/oauth/callback', (req, res) => {
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('Referrer-Policy', 'no-referrer');
  res.type('html').send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Couper Poster</title><body style="font-family:sans-serif;background:#111;color:#eee;padding:24px"><h2>✓ Allow ho gaya</h2><p>Ab upar address bar ka <b>poora link</b> copy karke server terminal mein paste kijiye.</p><p style="color:#999">Copy the full address from the address bar and paste it into the server terminal.</p></body>');
});

app.post('/auth/login', auth.login);
app.post('/auth/logout', auth.logout);
app.get('/auth/me', (req, res) => { const s = auth.readSession(auth.cookies(req)[auth.COOKIE]); res.json(s ? { user: s.u } : { user: null }); });

app.use('/api/v1', api);
// Optional Pro add-on: can add webhooks, API routes (under the same auth), jobs, tabs
plugins.load({ app, api, auth, scheduler, service: require('./service') });
if (cfg.mcpHttpEnabled) require('./mcp/http').mount(app);

app.use(express.static(path.join(cfg.ROOT, 'public'), { index: 'index.html' }));

// housekeeping: delete uploads older than 30 days
setInterval(() => {
  const dir = path.join(cfg.dataDir, 'uploads');
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const p = path.join(dir, f);
    try { if (Date.now() - fs.statSync(p).mtimeMs > 30 * 86400000) fs.unlinkSync(p); } catch { /* ignore */ }
  }
}, 6 * 3600000);

app.listen(cfg.port, cfg.host, () => {
  log.info(`${madeBy} v${BRAND.version} – listening on http://${cfg.host}:${cfg.port}  (dashboard: ${cfg.baseUrl})`);
  if (process.env.NO_WORKER !== '1') scheduler.start();
});
