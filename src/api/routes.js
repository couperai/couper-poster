'use strict';
// REST API v1 – same auth for dashboard (cookie) and agents (Bearer cp_… key).
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cfg = require('../config');
const svc = require('../service');
const { requireAuth, csrf, createApiKey } = require('../auth');
const { db } = require('../db');
const scheduler = require('../worker/scheduler');
const stats = require('../worker/stats');
const reportJob = require('../worker/report');

const r = express.Router();
const log = require('../log');
const wrap = fn => async (req, res) => {
  try { res.json(await fn(req, res)); }
  catch (e) {
    const status = e.status || (e.name === 'ZodError' ? 400 : 500);
    if (status >= 500) log.error('api', req.method, req.path, e);
    res.status(status).json({ error: e.name === 'ZodError' ? 'validation' : log.scrub(e.message), details: e.issues });
  }
};

r.use(requireAuth, csrf);

r.get('/health', wrap(() => svc.health()));
r.get('/features', wrap(() => svc.features()));
r.get('/events', wrap(req => svc.events(Number(req.query.limit) || 100)));

// Posts
r.get('/posts', wrap(req => svc.listPosts({ account: req.user.account || (/^ws:\d{1,9}(:\d{1,9})?$/.test(String(req.query.account || '')) ? String(req.query.account) : undefined), from: req.query.from ? Date.parse(req.query.from) : undefined, to: req.query.to ? Date.parse(req.query.to) : undefined, status: req.query.status, limit: Math.min(Number(req.query.limit) || 200, 1000) })));
r.post('/posts', wrap(req => svc.createPost(req.user.account ? { ...req.body, account: req.user.account } : req.body, req.user.via === 'session' ? 'dashboard' : 'api', { autoPublish: !!req.user.autoPublish })));
r.get('/posts/:id', wrap(req => { const p = svc.getPost(Number(req.params.id)); if (!p || (req.user.account && p.account !== req.user.account)) throw Object.assign(new Error('not found'), { status: 404 }); return p; }));
r.patch('/posts/:id', wrap(req => svc.updatePost(Number(req.params.id), req.body)));
r.post('/posts/:id/approve', wrap(req => svc.approve(Number(req.params.id), req.user.via)));
r.post('/posts/approve', wrap(req => svc.approveMany((Array.isArray(req.body.ids) ? req.body.ids : []).slice(0, 500).map(Number), req.user.via)));
r.post('/posts/:id/cancel', wrap(req => { if (req.user.account) { const p = svc.getPost(Number(req.params.id)); if (!p || p.account !== req.user.account) throw Object.assign(new Error('not found'), { status: 404 }); } return svc.cancel(Number(req.params.id)); }));
r.post('/posts/:id/publish-now', wrap(req => svc.publishNow(Number(req.params.id), req.user.via)));
r.post('/targets/:id/retry', wrap(req => svc.retry(Number(req.params.id))));
r.get('/posts/:id/stats', wrap(req => { if (req.user.account) { const p = svc.getPost(Number(req.params.id)); if (!p || p.account !== req.user.account) throw Object.assign(new Error('not found'), { status: 404 }); } return svc.postStats(Number(req.params.id)); }));

// Stats
const ACC_RE = /^ws:\d{1,9}(:\d{1,9})?$/;
r.get('/stats/overview', wrap(async req => {
  const account = req.user.account || (ACC_RE.test(String(req.query.account || '')) ? String(req.query.account) : undefined);
  const o = svc.overview({ account });
  // a workspace seen for the first time today: read its followers now (with its own tokens) instead of showing none
  if (account && !o.followers.length) {
    try { await require('../worker/stats').collectWorkspace(account); return svc.overview({ account }); } catch { /* not connected */ }
  }
  return o;
}));
r.get('/stats/best-slots', wrap(() => svc.bestSlots()));
r.get('/stats/daily.json', wrap(() => svc.dailyJson()));
r.get('/stats/export.csv', (req, res) => { res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', 'attachment; filename="couper-poster-stats.csv"'); res.send('﻿' + svc.csv()); });

// Inbox + rules
r.get('/comments', wrap(req => svc.comments({ account: req.query.account ? String(req.query.account) : undefined, platform: req.query.platform, unreplied: req.query.unreplied === '1', limit: Number(req.query.limit) || 100 })));
r.post('/comments/:id/reply', wrap(req => svc.replyComment(Number(req.params.id), String(req.body.text || '').slice(0, 1000), req.user.via)));
r.get('/rules', wrap(() => svc.listRules()));
r.post('/rules', wrap(req => svc.saveRule(req.body)));
r.put('/rules/:id', wrap(req => svc.saveRule(req.body, Number(req.params.id))));
r.delete('/rules/:id', wrap(req => svc.deleteRule(Number(req.params.id))));

// Jobs (manual triggers)
r.post('/jobs/sync', wrap(() => scheduler.syncSchedule()));
r.post('/jobs/stats', wrap(() => stats.collect()));
r.post('/jobs/push-stats', wrap(async () => { const j = await stats.pushDaily(); return { posts: j.posts.length }; }));
r.post('/jobs/report', wrap(() => reportJob.sendMorning()));
r.get('/jobs/report/preview', wrap(() => reportJob.build()));

// API keys (dashboard session only)
r.get('/api-keys', wrap(() => db.prepare('SELECT id,name,prefix,created_at,last_used_at,revoked,account,auto_publish FROM api_keys ORDER BY id DESC').all()));
r.post('/api-keys', wrap(req => {
  if (req.user.via !== 'session') throw Object.assign(new Error('session only'), { status: 403 });
  const account = req.body.account ? String(req.body.account) : null;
  if (account && !/^[a-z0-9:_+-]{1,120}$/i.test(account)) throw Object.assign(new Error('bad account'), { status: 400 });
  const autoPublish = !!(account && req.body.auto_publish);
  return { key: createApiKey(String(req.body.name || 'agent').slice(0, 60), account, autoPublish), account, auto_publish: autoPublish, note: 'Copy now – it will not be shown again.' };
}));
r.delete('/api-keys/:id', wrap(req => { if (req.user.via !== 'session') throw Object.assign(new Error('session only'), { status: 403 }); db.prepare('UPDATE api_keys SET revoked=1 WHERE id=?').run(Number(req.params.id)); return { ok: true }; }));

// Upload (no app-side size limit; streamed to disk). Served publicly at /media/<random>.<ext> so Meta/YouTube can fetch it.
const UP = path.join(cfg.dataDir, 'uploads');
fs.mkdirSync(UP, { recursive: true });
r.post('/upload', (req, res) => {
  const ext = String(req.query.ext || req.headers['x-file-ext'] || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
  if (!['mp4', 'mov', 'jpg', 'jpeg', 'png', 'webp'].includes(ext)) return res.status(400).json({ error: 'allowed: mp4 mov jpg jpeg png webp' });
  const name = crypto.randomBytes(16).toString('hex') + '.' + ext;
  const file = path.join(UP, name);
  const out = fs.createWriteStream(file, { mode: 0o640 });
  req.on('aborted', () => { out.destroy(); fs.rm(file, { force: true }, () => {}); });
  req.pipe(out);
  out.on('finish', () => res.json({ url: `${cfg.baseUrl.replace(/\/$/, '')}/media/${name}`, bytes: out.bytesWritten }));
  out.on('error', e => res.status(500).json({ error: e.message }));
});

module.exports = r;
