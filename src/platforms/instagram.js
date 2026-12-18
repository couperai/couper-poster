'use strict';
// Instagram API with Facebook Login: Reels, feed image post, carousel, story + insights + comments.
const cfg = require('../config');
const g = require('./graph');

const token = () => cfg.igToken || cfg.fbPageToken;
const IG = () => cfg.igUserId;

async function containerStatus(id) {
  return g.get('/' + id, { fields: 'status_code,status' }, { token: token() });
}

// Wait until a container is FINISHED. Returns 'FINISHED' or 'IN_PROGRESS' (caller re-checks next tick).
async function waitContainer(id, maxMs = 4 * 60 * 1000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const s = await containerStatus(id);
    if (s.status_code === 'FINISHED') return 'FINISHED';
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new g.ApiError(`IG container ${s.status_code}: ${s.status || ''}`);
    await g.sleep(8000);
  }
  return 'IN_PROGRESS';
}

async function createContainers(post) {
  const o = post.options.instagram || {};
  const caption = o.caption ?? post.caption ?? '';
  const type = post.type;
  if (['reel', 'short', 'long'].includes(type)) {
    if (!post.video_url) throw new g.ApiError('video_url missing');
    const p = { media_type: 'REELS', video_url: post.video_url, caption, share_to_feed: o.share_to_feed ?? true };
    if (post.cover_url && o.use_cover !== false) p.cover_url = post.cover_url;
    if (o.thumb_offset_ms != null) p.thumb_offset = o.thumb_offset_ms;
    if (o.collaborators) p.collaborators = o.collaborators;
    if (o.audio_name) p.audio_name = o.audio_name;
    if (o.trial_reels) p.trial_params = o.trial_reels; // e.g. {"graduation_strategy":"MANUAL"}
    const r = await g.post(`/${IG()}/media`, p, { token: token() });
    return { container: r.id };
  }
  if (type === 'story') {
    const p = { media_type: 'STORIES' };
    if (post.video_url) p.video_url = post.video_url; else if (post.images[0] || post.cover_url) p.image_url = post.images[0] || post.cover_url;
    else throw new g.ApiError('story needs video_url or image');
    const r = await g.post(`/${IG()}/media`, p, { token: token() });
    return { container: r.id };
  }
  if (type === 'post') {
    const img = post.images[0] || post.cover_url;
    if (!img) throw new g.ApiError('image missing for post');
    const r = await g.post(`/${IG()}/media`, { image_url: img, caption }, { token: token() });
    return { container: r.id };
  }
  if (type === 'carousel') {
    const items = (post.images || []).slice(0, 10);
    if (items.length < 2) throw new g.ApiError('carousel needs 2-10 images');
    const children = [];
    for (const u of items) {
      const isVid = /\.(mp4|mov)(\?|$)/i.test(u);
      const r = await g.post(`/${IG()}/media`, isVid ? { media_type: 'VIDEO', video_url: u, is_carousel_item: true } : { image_url: u, is_carousel_item: true }, { token: token() });
      children.push(r.id);
    }
    for (const c of children) { const s = await waitContainer(c, 3 * 60 * 1000); if (s !== 'FINISHED') throw new g.ApiError('carousel child still processing', { transient: true }); }
    const r = await g.post(`/${IG()}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption }, { token: token() });
    return { container: r.id, children };
  }
  throw new g.ApiError('unsupported type for instagram: ' + type);
}

/**
 * Publish. Resumable: `state` keeps container id so a retry/next tick doesn't re-upload.
 * Returns { done:true, remote_id, permalink } or { done:false, state } when still processing.
 */
async function publish(post, state = {}) {
  if (!state.container) Object.assign(state, await createContainers(post));
  const s = await waitContainer(state.container);
  if (s !== 'FINISHED') return { done: false, state };
  const r = await g.post(`/${IG()}/media_publish`, { creation_id: state.container }, { token: token() });
  let permalink = null;
  try { permalink = (await g.get('/' + r.id, { fields: 'permalink' }, { token: token() })).permalink; } catch { /* stories have none */ }
  return { done: true, remote_id: r.id, permalink, state };
}

async function publishingLimit() {
  const r = await g.get(`/${IG()}/content_publishing_limit`, { fields: 'quota_usage,config' }, { token: token() });
  return (r.data && r.data[0]) || r;
}

const REEL_METRICS = ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions', 'ig_reels_avg_watch_time',
  'ig_reels_video_view_total_time', 'reels_skip_rate', 'follows', 'profile_visits', 'facebook_views'];
const FEED_METRICS = ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions', 'follows', 'profile_visits'];
const STORY_METRICS = ['views', 'reach', 'replies', 'shares', 'total_interactions', 'navigation', 'follows', 'profile_visits'];

async function mediaInsights(mediaId, type) {
  const metrics = type === 'story' ? STORY_METRICS : ['reel', 'short', 'long'].includes(type) ? REEL_METRICS : FEED_METRICS;
  const raw = await g.insightsTolerant(`/${mediaId}/insights`, metrics, {}, token());
  let basic = {};
  try { basic = await g.get('/' + mediaId, { fields: 'like_count,comments_count,timestamp,permalink,media_product_type' }, { token: token() }); } catch (e) { if (e.transient) throw e; }
  return {
    views: raw.views ?? null,
    reach: raw.reach ?? null,
    likes: raw.likes ?? basic.like_count ?? null,
    comments: raw.comments ?? basic.comments_count ?? null,
    shares: raw.shares ?? null,
    saves: raw.saved ?? null,
    follows: raw.follows ?? null,
    profile_visits: raw.profile_visits ?? null,
    interactions: raw.total_interactions ?? null,
    avg_watch_sec: raw.ig_reels_avg_watch_time != null ? raw.ig_reels_avg_watch_time / 1000 : null,
    total_watch_sec: raw.ig_reels_video_view_total_time != null ? raw.ig_reels_video_view_total_time / 1000 : null,
    skip_rate_3s: raw.reels_skip_rate ?? null, // % of views that skipped in first 3 seconds
    facebook_views: raw.facebook_views ?? null,
    replies: raw.replies ?? null,
    raw,
  };
}

async function account() {
  const r = await g.get('/' + IG(), { fields: 'followers_count,follows_count,media_count,username' }, { token: token() });
  return { followers: r.followers_count, media_count: r.media_count, username: r.username };
}

async function comments(mediaId) {
  const r = await g.get(`/${mediaId}/comments`, { fields: 'id,text,username,timestamp,replies{id,text,username,timestamp}', limit: 50 }, { token: token() });
  const out = [];
  for (const c of r.data || []) {
    out.push({ remote_id: c.id, author: c.username, text: c.text, created_at: Date.parse(c.timestamp), parent_remote_id: null });
    for (const rep of (c.replies && c.replies.data) || []) out.push({ remote_id: rep.id, author: rep.username, text: rep.text, created_at: Date.parse(rep.timestamp), parent_remote_id: c.id });
  }
  return out;
}

const reply = (commentId, message) => g.post(`/${commentId}/replies`, { message }, { token: token() });
// Private reply: one DM to the commenter (needs instagram_manage_messages). Meta enforces its own time window.
const privateReply = (commentId, text) => g.post(`/${IG()}/messages`, { recipient: { comment_id: commentId }, message: { text } }, { token: token() });
const hideComment = (commentId, hide = true) => g.post('/' + commentId, { hide }, { token: token() });

module.exports = { publish, publishingLimit, mediaInsights, account, comments, reply, privateReply, hideComment };
