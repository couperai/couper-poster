'use strict';
// Threads API (Meta): text / image / video posts, replies (comments) and insights. Long-lived token refreshed weekly.
const cfg = require('../config');
const { request, ApiError } = require('./http');
const { kvGet, kvSet } = require('../db');

const API = 'https://graph.threads.net/v1.0';
const T = () => kvGet('threads_token', null)?.token || cfg.threadsToken;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function container(params) {
  const r = await request('POST', `${API}/${cfg.threadsUserId}/threads`, { form: { ...params, access_token: T() } });
  return r.id;
}
async function waitReady(id, maxMs = 4 * 60000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const s = await request('GET', `${API}/${id}`, { query: { fields: 'status,error_message', access_token: T() } });
    if (s.status === 'FINISHED') return true;
    if (s.status === 'ERROR' || s.status === 'EXPIRED') throw new ApiError('Threads container ' + s.status + ': ' + (s.error_message || ''));
    await sleep(6000);
  }
  return false;
}

async function publish(post, state = {}) {
  const o = post.options.threads || {};
  const text = (o.caption ?? post.caption ?? '').slice(0, 500);
  if (!state.container) {
    if (['reel', 'short', 'long'].includes(post.type) && post.video_url) state.container = await container({ media_type: 'VIDEO', video_url: post.video_url, text });
    else if (post.images[0] || post.cover_url) state.container = await container({ media_type: 'IMAGE', image_url: post.images[0] || post.cover_url, text });
    else state.container = await container({ media_type: 'TEXT', text });
  }
  if (!(await waitReady(state.container))) return { done: false, state };
  const r = await request('POST', `${API}/${cfg.threadsUserId}/threads_publish`, { form: { creation_id: state.container, access_token: T() } });
  let permalink = null;
  try { permalink = (await request('GET', `${API}/${r.id}`, { query: { fields: 'permalink', access_token: T() } })).permalink; } catch { /* ignore */ }
  return { done: true, remote_id: r.id, permalink, state };
}

async function mediaInsights(id) {
  const r = await request('GET', `${API}/${id}/insights`, { query: { metric: 'views,likes,replies,reposts,quotes,shares', access_token: T() } }).catch(() => ({ data: [] }));
  const m = {}; for (const x of r.data || []) m[x.name] = (x.values && x.values[0] && x.values[0].value) ?? (x.total_value && x.total_value.value);
  return { views: m.views ?? null, likes: m.likes ?? null, comments: m.replies ?? null, shares: (m.reposts || 0) + (m.quotes || 0) + (m.shares || 0) || null, raw: m };
}

async function comments(id) {
  const r = await request('GET', `${API}/${id}/replies`, { query: { fields: 'id,text,username,timestamp', access_token: T() } });
  return (r.data || []).map(c => ({ remote_id: c.id, author: c.username, text: c.text || '', created_at: Date.parse(c.timestamp), parent_remote_id: null }));
}
async function reply(replyToId, text) {
  const id = await container({ media_type: 'TEXT', text: text.slice(0, 500), reply_to_id: replyToId });
  await waitReady(id, 60000);
  return request('POST', `${API}/${cfg.threadsUserId}/threads_publish`, { form: { creation_id: id, access_token: T() } });
}
async function account() {
  const r = await request('GET', `${API}/me`, { query: { fields: 'username', access_token: T() } });
  const f = await request('GET', `${API}/${cfg.threadsUserId}/threads_insights`, { query: { metric: 'followers_count', access_token: T() } }).catch(() => ({ data: [] }));
  const fc = (f.data || [])[0];
  return { followers: fc ? (fc.total_value ? fc.total_value.value : null) : null, username: r.username };
}
// long-lived token refresh (valid 60 days, refreshable after 24h)
async function refreshToken() {
  const r = await request('GET', 'https://graph.threads.net/refresh_access_token', { query: { grant_type: 'th_refresh_token', access_token: T() } });
  kvSet('threads_token', { token: r.access_token, at: Date.now(), expires_in: r.expires_in });
  return { ok: true, expires_in_days: Math.round(r.expires_in / 86400) };
}

module.exports = { publish, mediaInsights, comments, reply, account, refreshToken, types: ['post', 'reel', 'short', 'long', 'carousel'] };
