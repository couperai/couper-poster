'use strict';
// Shared business logic for REST API, dashboard and MCP server.
const { z } = require('zod');
const cfg = require('./config');
const { db, now, J, event, getPost, listPosts, upsertPost, setPostStatus, kvGet, PLATFORMS } = require('./db');
const publisher = require('./worker/publisher');
const analytics = require('./worker/analytics');
const stats = require('./worker/stats');
const inbox = require('./worker/inbox');
const yt = require('./platforms/youtube');
const { checkUrlSyntax } = require('./net');
const plugins = require('./plugins');

// platforms that accept a post with no image/video
const TEXT_OK = ['linkedin', 'threads', 'bluesky', 'telegram', 'gbp', 'reddit', 'quora', 'facebook'];
const PostInput = z.object({
  ext_id: z.string().max(120).optional(),
  type: z.enum(['reel', 'short', 'long', 'post', 'carousel', 'story', 'text']).default('reel'),
  scheduled_at: z.union([z.string(), z.number()]).describe('ISO time (e.g. 2026-12-16T19:00:00+05:30) or unix ms. Use "auto" for best time slot.'),
  platforms: z.array(z.enum(PLATFORMS)).optional(),
  video_url: z.string().url().optional(),
  cover_url: z.string().url().optional(),
  images: z.array(z.string().url()).max(10).optional(),
  caption: z.string().max(2200).default(''),
  topic: z.string().optional(), niche: z.string().optional(),
  account: z.string().regex(/^[a-z0-9:_+-]{1,120}$/i).optional().describe('Connected account to post from (Pro: ws:<workspace id>). Empty = the main .env account.'),
  options: z.object({
    instagram: z.record(z.string(), z.any()).optional(),
    facebook: z.record(z.string(), z.any()).optional(),
    linkedin: z.record(z.string(), z.any()).optional(), gbp: z.record(z.string(), z.any()).optional(),
    pinterest: z.record(z.string(), z.any()).optional(), threads: z.record(z.string(), z.any()).optional(),
    bluesky: z.record(z.string(), z.any()).optional(), telegram: z.record(z.string(), z.any()).optional(),
    reddit: z.record(z.string(), z.any()).optional(), quora: z.record(z.string(), z.any()).optional(),
    youtube: z.object({
      title: z.string().max(100).optional(), description: z.string().max(5000).optional(), tags: z.array(z.string()).optional(),
      privacy: z.enum(['private', 'unlisted', 'public']).optional(), publish_at: z.string().optional(), playlist_id: z.string().optional(),
      category_id: z.string().optional(), made_for_kids: z.boolean().optional(), set_thumbnail: z.boolean().optional(), synthetic: z.boolean().optional(),
      language: z.string().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/).optional(), audio_language: z.string().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/).optional(),
    }).passthrough().optional(),
  }).default({}),
  approved: z.boolean().optional(),
});

function resolveTime(v, platforms) {
  if (v === 'auto') {
    const slots = analytics.bestSlots()[platforms[0] || 'instagram'];
    const today = new Date().toLocaleDateString('en-CA', { timeZone: cfg.tz });
    const { toEpoch } = require('./worker/importer');
    for (let d = 0; d < 3; d++) {
      const day = new Date(Date.now() + d * 86400000).toLocaleDateString('en-CA', { timeZone: cfg.tz });
      for (const s of slots) { const t = toEpoch(day || today, s); if (t > now() + 10 * 60000) return t; }
    }
    return now() + 3600000;
  }
  const t = typeof v === 'number' ? v : Date.parse(v);
  if (isNaN(t)) throw Object.assign(new Error('invalid scheduled_at'), { status: 400 });
  return t;
}

function checkMedia(p) { [p.video_url, p.cover_url, ...(p.images || [])].filter(Boolean).forEach(checkUrlSyntax); }

// Public actions (approve, publish now, replying) need a human dashboard session unless AGENT_CAN_PUBLISH=true.
function humanOnly(actor, what) {
  if (actor === 'session' || cfg.agentCanPublish) return;
  throw Object.assign(new Error(`${what} needs human approval in the dashboard (set AGENT_CAN_PUBLISH=true to allow agents)`), { status: 403 });
}

function createPost(body, source = 'api', { autoPublish = false } = {}) {
  const p = PostInput.parse(body);
  if (autoPublish) { p.approved = true; p.forcePending = false; } // a workspace key the owner set to publish without approval
  else if (source !== 'dashboard' && !cfg.agentCanPublish) { p.approved = false; p.forcePending = true; }
  checkMedia(p);
  if (['reel', 'short', 'long'].includes(p.type) && !p.video_url) throw Object.assign(new Error('video_url required for video posts'), { status: 400 });
  if (['post', 'carousel'].includes(p.type) && !(p.images && p.images.length) && !p.cover_url) throw Object.assign(new Error('images required'), { status: 400 });
  if (p.type === 'text') {
    const bad = (p.platforms || []).filter(x => !TEXT_OK.includes(x));
    if (!p.platforms || !p.platforms.length || bad.length) throw Object.assign(new Error(`text-only posts work on ${TEXT_OK.join(', ')} – remove: ${bad.join(', ') || 'instagram, facebook, youtube'}`), { status: 400 });
  }
  p.scheduled_at = resolveTime(p.scheduled_at, p.platforms || []);
  if (!p.ext_id) p.ext_id = `${source}_${now().toString(36)}${require('crypto').randomBytes(3).toString('hex')}`; // random part: two posts in the same millisecond must not merge
  const r = upsertPost(p, { source });
  event('info', 'create', `post ${p.ext_id} created via ${source}`, r.id);
  return getPost(r.id);
}

function updatePost(id, body) {
  const cur = getPost(id);
  if (!cur) throw Object.assign(new Error('not found'), { status: 404 });
  if (!['pending_approval', 'approved'].includes(cur.status)) throw Object.assign(new Error('only unpublished posts can be edited'), { status: 409 });
  const merged = { ext_id: cur.ext_id, type: cur.type, scheduled_at: cur.scheduled_at, platforms: cur.targets.map(t => t.platform), video_url: cur.video_url || undefined, cover_url: cur.cover_url || undefined, images: cur.images, caption: cur.caption, topic: cur.topic || undefined, niche: cur.niche || undefined, options: cur.options, account: cur.account || undefined, ...body };
  const p = PostInput.parse(merged);
  checkMedia(p);
  p.scheduled_at = resolveTime(p.scheduled_at, p.platforms || []);
  upsertPost(p, { source: cur.source });
  return getPost(id);
}

function approve(id, actor = 'session') { humanOnly(actor, 'Approve'); const p = getPost(id); if (!p) throw Object.assign(new Error('not found'), { status: 404 }); if (p.status !== 'pending_approval') return p; setPostStatus(id, 'approved'); event('info', 'approve', `approved ${p.ext_id}`, id); return getPost(id); }
function approveMany(ids, actor = 'session') { return ids.map(id => approve(id, actor)); }
function cancel(id) {
  const p = getPost(id); if (!p) throw Object.assign(new Error('not found'), { status: 404 });
  db.prepare(`UPDATE targets SET status='cancelled' WHERE post_id=? AND status IN ('queued')`).run(id);
  if (['pending_approval', 'approved', 'publishing'].includes(p.status)) setPostStatus(id, 'cancelled');
  event('info', 'cancel', `cancelled ${p.ext_id}`, id); return getPost(id);
}
function publishNow(id, actor = 'session') {
  humanOnly(actor, 'Publish now');
  const p = getPost(id); if (!p) throw Object.assign(new Error('not found'), { status: 404 });
  if (!['pending_approval', 'approved', 'publishing'].includes(p.status)) throw Object.assign(new Error('post already ' + p.status), { status: 409 });
  db.prepare('UPDATE posts SET scheduled_at=?, status=? WHERE id=?').run(now(), 'approved', id);
  db.prepare(`UPDATE targets SET next_attempt_at=NULL WHERE post_id=? AND status='queued'`).run(id);
  event('info', 'publish_now', `publish-now requested for ${p.ext_id}`, id);
  setImmediate(() => publisher.publishDue().catch(() => {}));
  return getPost(id);
}
function retry(targetId) { publisher.retryTarget(targetId); return { ok: true }; }

function postStats(id) {
  const p = getPost(id); if (!p) throw Object.assign(new Error('not found'), { status: 404 });
  return p.targets.map(t => {
    const s = db.prepare('SELECT metrics, collected_at FROM stats WHERE target_id=? ORDER BY collected_at DESC LIMIT 1').get(t.id);
    const m = s ? J(s.metrics) : {};
    delete m.raw;
    return { platform: t.platform, status: t.status, permalink: t.permalink, collected_at: s && s.collected_at, metrics: m, derived: analytics.derive(m, p.duration_sec) };
  });
}

// account: a workspace ("ws:3") → only its posts and followers; empty → everything, as before
function overview({ account } = {}) {
  const rows = analytics.latestRows({ days: 30, account });
  const sum = k => rows.reduce((s, r) => s + (Number(r.metrics[k]) || 0), 0);
  const o = {
    posts_30d: new Set(rows.map(r => r.post_id)).size,
    views_30d: sum('views'), likes_30d: sum('likes'), comments_30d: sum('comments'), shares_30d: sum('shares'), saves_30d: sum('saves'),
    followers: account
      ? db.prepare(`SELECT platform, followers, day FROM account_stats_ws a WHERE account=? AND day=(SELECT MAX(day) FROM account_stats_ws b WHERE b.account=a.account AND b.platform=a.platform)`).all(account)
      : db.prepare(`SELECT platform, followers, day FROM account_stats a WHERE day=(SELECT MAX(day) FROM account_stats b WHERE b.platform=a.platform)`).all(),
    growth: analytics.followerGrowth(60, account),
    account: account || null,
    hints: [],
    recent: rows.slice(0, 50).map(r => ({ post_id: r.post_id, ext_id: r.ext_id, platform: r.platform, type: r.type, niche: r.niche, posted_at: r.posted_at, permalink: r.permalink, metrics: r.metrics, derived: r.derived })),
  };
  for (const fn of plugins.hooks.overview) { try { fn(o, rows); } catch { /* ignore */ } }
  return o;
}

function health() {
  return {
    version: require('../package.json').version,
    posting_enabled: cfg.postingEnabled, auto_approve: cfg.autoApprove, auto_reply: cfg.autoReplyEnabled,
    platforms: cfg.has, timezone: cfg.tz, graph_version: cfg.graphVersion,
    youtube_uploads_today: yt.uploadsToday(), youtube_daily_limit: cfg.ytDailyUploadLimit,
    jobs: Object.fromEntries(['sync', 'publish', 'inbox', 'stats', 'daily'].map(k => [k, kvGet('last_' + k)])),
    queue: db.prepare(`SELECT status, COUNT(*) c FROM posts GROUP BY status`).all(),
    edition: plugins.state.edition, pro: plugins.state.pro, made_by: require('./brand').madeBy,
  };
}

function events(limit = 100) { return db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT ?').all(Math.min(limit, 500)); }

function comments({ platform, unreplied, limit = 100, account } = {}) {
  const w = ["author != '(you)'"]; const a = [];
  if (account) { w.push('c.account=?'); a.push(account); }
  if (platform) { w.push('c.platform=?'); a.push(platform); }
  if (unreplied) w.push('c.replied=0');
  return db.prepare(`SELECT c.*, p.ext_id, t.permalink FROM comments c LEFT JOIN targets t ON t.id=c.target_id LEFT JOIN posts p ON p.id=t.post_id
    WHERE ${w.join(' AND ')} ORDER BY c.created_at DESC LIMIT ?`).all(...a, Math.min(limit, 500));
}
async function replyComment(id, text, actor = 'session') {
  humanOnly(actor, 'Replying to comments');
  const c = db.prepare('SELECT * FROM comments WHERE id=?').get(id);
  if (!c) throw Object.assign(new Error('not found'), { status: 404 });
  if (!cfg.postingEnabled) throw Object.assign(new Error('POSTING_ENABLED=false (dry-run) – replies are disabled'), { status: 409 });
  await inbox.replyTo(c.platform, c.remote_id, text);
  return { ok: true };
}

const Rule = z.object({ keyword: z.string().min(1).max(200), match: z.enum(['contains', 'exact', 'regex']).default('contains'), channel: z.enum(['comment', 'dm', 'both']).default('both'), reply_text: z.string().min(1).max(1000), dm_text: z.string().max(1000).optional().nullable(), platforms: z.array(z.enum(PLATFORMS)).default(['instagram', 'facebook', 'youtube', 'linkedin', 'threads']), active: z.boolean().default(true) });
function listRules() { return db.prepare('SELECT * FROM rules ORDER BY id').all(); }
function saveRule(body, id) {
  const r = Rule.parse(body);
  const v = { ...r, platforms: r.platforms.join(','), active: r.active ? 1 : 0, dm_text: r.dm_text || null };
  if (id) db.prepare('UPDATE rules SET keyword=@keyword, match=@match, channel=@channel, reply_text=@reply_text, dm_text=@dm_text, platforms=@platforms, active=@active WHERE id=@id').run({ ...v, id: Number(id) });
  else id = db.prepare('INSERT INTO rules(keyword,match,channel,reply_text,dm_text,platforms,active,created_at) VALUES(@keyword,@match,@channel,@reply_text,@dm_text,@platforms,@active,@t)').run({ ...v, t: now() }).lastInsertRowid;
  return db.prepare('SELECT * FROM rules WHERE id=?').get(id);
}
function deleteRule(id) { db.prepare('DELETE FROM rules WHERE id=?').run(id); return { ok: true }; }

function features() {
  return { edition: plugins.state.edition, pro: plugins.isPro(), pro_features: plugins.isPro() ? plugins.state.features : plugins.PRO_FEATURES, made_by: require('./brand').madeBy, version: require('../package.json').version };
}

module.exports = {
  PostInput, createPost, updatePost, approve, approveMany, cancel, publishNow, retry, getPost, listPosts, humanOnly,
  postStats, overview, bestSlots: () => analytics.bestSlots(), features,
  health, events, comments, replyComment, listRules, saveRule, deleteRule, PLATFORMS,
  dailyJson: () => stats.buildDailyJson(), csv: () => stats.toCsv(),
};
