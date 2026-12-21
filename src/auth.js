'use strict';
// Dashboard login (bcrypt hash + HMAC-signed cookie) and API keys (Bearer, stored as sha256 hash).
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const cfg = require('./config');
const { db, now } = require('./db');

const COOKIE = 'cp_session';
const TTL = 7 * 86400000;
const secret = () => {
  if (cfg.sessionSecret && cfg.sessionSecret.length >= 32) return cfg.sessionSecret;
  throw new Error('SESSION_SECRET missing/short in .env (need 32+ chars)');
};

const sign = v => crypto.createHmac('sha256', secret()).update(v).digest('base64url');
// p = fingerprint of the current password hash: changing the password logs out every old session
const pwFp = () => crypto.createHash('sha256').update(cfg.adminPasswordHash || '').digest('base64url').slice(0, 16);
function makeSession(user) { const v = Buffer.from(JSON.stringify({ u: user, e: now() + TTL, p: pwFp() })).toString('base64url'); return `${v}.${sign(v)}`; }
function readSession(raw) {
  if (!raw || !raw.includes('.')) return null;
  const [v, s] = raw.split('.');
  const exp = sign(v);
  if (s.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(exp))) return null;
  try { const o = JSON.parse(Buffer.from(v, 'base64url').toString()); return o.e > now() && o.p === pwFp() ? o : null; } catch { return null; }
}
function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}

// brute-force protection: 8 failed tries per IP per 15 min
const fails = new Map();
function tooMany(ip) { const f = fails.get(ip); return f && f.n >= 8 && f.t > now() - 15 * 60000; }
function addFail(ip) { const f = fails.get(ip) || { n: 0, t: now() }; if (f.t < now() - 15 * 60000) { f.n = 0; f.t = now(); } f.n++; fails.set(ip, f); }

async function login(req, res) {
  const ip = req.ip;
  if (tooMany(ip)) return res.status(429).json({ error: 'Too many attempts, try after 15 minutes' });
  const { username, password } = req.body || {};
  const okUser = username && crypto.timingSafeEqual(Buffer.from(String(username).padEnd(64).slice(0, 64)), Buffer.from(cfg.adminUser.padEnd(64).slice(0, 64)));
  const okPass = cfg.adminPasswordHash && password && await bcrypt.compare(String(password), cfg.adminPasswordHash);
  if (!okUser || !okPass) { addFail(ip); return res.status(401).json({ error: 'Wrong username or password' }); }
  fails.delete(ip);
  res.setHeader('Set-Cookie', `${COOKIE}=${makeSession(username)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${TTL / 1000}${cfg.cookieSecure ? '; Secure' : ''}`);
  res.json({ ok: true });
}
function logout(req, res) { res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`); res.json({ ok: true }); }

const hashKey = k => crypto.createHash('sha256').update(k).digest('hex');
// account: a workspace key ("ws:3") – such a key can only see and post for that workspace
// autoPublish (workspace keys only): its posts go straight to the queue as approved instead of waiting in the dashboard
function createApiKey(name, account = null, autoPublish = false) {
  const key = 'cp_' + crypto.randomBytes(24).toString('base64url');
  db.prepare('INSERT INTO api_keys(name,key_hash,prefix,created_at,account,auto_publish) VALUES(?,?,?,?,?,?)').run(name, hashKey(key), key.slice(0, 7), now(), account || null, account && autoPublish ? 1 : 0);
  return key; // shown once
}
function checkApiKey(key) {
  if (!key || !key.startsWith('cp_')) return null;
  const row = db.prepare('SELECT * FROM api_keys WHERE key_hash=? AND revoked=0').get(hashKey(key));
  if (row) db.prepare('UPDATE api_keys SET last_used_at=? WHERE id=?').run(now(), row.id);
  return row;
}

// Middleware: session cookie OR Bearer API key
function requireAuth(req, res, next) {
  const s = readSession(cookies(req)[COOKIE]);
  if (s) { req.user = { name: s.u, via: 'session' }; return next(); }
  const h = req.headers.authorization || '';
  const key = h.startsWith('Bearer ') ? h.slice(7).trim() : null;
  const k = checkApiKey(key);
  if (k) {
    req.user = { name: 'api:' + k.name, via: 'api_key', account: k.account || null, autoPublish: !!(k.account && k.auto_publish) };
    if (k.account && !scopedAllowed(req)) return res.status(403).json({ error: 'this key belongs to one workspace and can only manage its posts' });
    return next();
  }
  res.status(401).json({ error: 'unauthorized' });
}
// what a workspace key may call (paths relative to /api/v1); everything else (stats, DMs, settings, other accounts) is refused
const SCOPED = [['GET', /^\/health$/], ['GET', /^\/posts$/], ['POST', /^\/posts$/], ['GET', /^\/posts\/\d+$/], ['POST', /^\/posts\/\d+\/cancel$/], ['GET', /^\/posts\/\d+\/stats$/]];
const scopedAllowed = req => SCOPED.some(([m, re]) => m === req.method && re.test(req.path));

// CSRF-lite: cookie sessions must send X-Requested-With on writes (SameSite=Strict also protects)
function csrf(req, res, next) {
  if (req.method === 'GET' || req.user.via === 'api_key') return next();
  if (req.headers['x-requested-with'] !== 'couper-poster') return res.status(403).json({ error: 'csrf' });
  next();
}

module.exports = { login, logout, requireAuth, csrf, createApiKey, checkApiKey, readSession, cookies, COOKIE };
