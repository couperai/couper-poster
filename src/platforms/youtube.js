'use strict';
// YouTube Data API v3 + YouTube Analytics API v2 (OAuth refresh token, no paid service).
const fs = require('fs');
const path = require('path');
const cfg = require('../config');
const { ApiError, sleep } = require('./graph');
const { kvGet, kvSet } = require('../db');
const { safeFetch } = require('../net');

// Access tokens are cached per refresh token (one entry per connected channel). A single shared cache once let a
// workspace's upload use another channel's token, so the video went to the wrong channel.
const crypto = require('crypto');
const tokenCache = new Map(); // sha256(client id + refresh token) -> { token, exp, channelId, channelAt }
const cacheKey = () => crypto.createHash('sha256').update(`${cfg.googleClientId}\n${cfg.ytRefreshToken}`).digest('hex');

async function accessToken() {
  if (!cfg.ytRefreshToken) throw new ApiError('YouTube is not connected for this account', { status: 409 });
  const key = cacheKey();
  const c = tokenCache.get(key);
  if (c && c.token && Date.now() < c.exp - 60000) return c.token;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cfg.googleClientId, client_secret: cfg.googleClientSecret, refresh_token: cfg.ytRefreshToken, grant_type: 'refresh_token' }),
  });
  const b = await res.json();
  if (!res.ok) throw new ApiError('Google token refresh failed: ' + (b.error_description || b.error), { status: res.status, transient: res.status >= 500 });
  if (tokenCache.size > 500) tokenCache.clear();
  tokenCache.set(key, { ...(c || {}), token: b.access_token, exp: Date.now() + b.expires_in * 1000 });
  return b.access_token;
}

// Which channel this token really belongs to (channels?mine=true), cached 10 minutes per token.
async function myChannelId() {
  const key = cacheKey(); await accessToken();
  const c = tokenCache.get(key);
  if (c && c.channelId && Date.now() - c.channelAt < 600000) return c.channelId;
  const { body } = await api('GET', 'https://www.googleapis.com/youtube/v3/channels', { query: { part: 'id', mine: 'true' } });
  const id = ((body.items || [])[0] || {}).id || null;
  if (!id) throw new ApiError('This Google login has no YouTube channel', { status: 409 });
  tokenCache.set(key, { ...tokenCache.get(key), channelId: id, channelAt: Date.now() });
  return id;
}

// Stop before anything is uploaded or changed if the token is not the expected channel.
// A workspace always has its channel id (saved when it was connected); the .env account checks YT_CHANNEL_ID when set.
async function assertChannel() {
  const want = cfg.ytChannelId || '';
  if (!want) {
    if (cfg.currentAccount && cfg.currentAccount()) throw new ApiError(`YouTube channel id missing for ${cfg.currentAccount()} – reconnect YouTube in this workspace`, { status: 409, code: 'wrong_channel' });
    return null;
  }
  const got = await myChannelId();
  if (got !== want) throw new ApiError(`Stopped: this login is YouTube channel ${got}, but ${cfg.currentAccount ? cfg.currentAccount() || 'this account' : 'this account'} is channel ${want}. Nothing was uploaded.`, { status: 409, code: 'wrong_channel' });
  return got;
}

async function api(method, url, { query, json, headers = {}, body } = {}) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null) u.searchParams.set(k, v);
  const h = { Authorization: 'Bearer ' + (await accessToken()), ...headers };
  if (json) h['Content-Type'] = 'application/json';
  let res;
  try { res = await fetch(u, { method, headers: h, body: json ? JSON.stringify(json) : body, duplex: body && typeof body.pipe === 'function' ? 'half' : undefined }); }
  catch (e) { throw new ApiError('network: ' + e.message, { transient: true }); }
  const text = await res.text();
  let b; try { b = text ? JSON.parse(text) : {}; } catch { b = { raw: text }; }
  if (!res.ok) {
    const reason = b.error && b.error.errors && b.error.errors[0] && b.error.errors[0].reason;
    throw new ApiError(`YouTube ${res.status}: ${(b.error && b.error.message) || text.slice(0, 300)}`, { status: res.status, code: reason, transient: res.status >= 500 || res.status === 429, body: b });
  }
  return { body: b, res };
}

// ---- quota guard (uploads per Pacific-time day) ----
function ptDay() { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }); }
function uploadsToday() { const q = kvGet('yt_uploads', {}); return q.day === ptDay() ? q.count : 0; }
function countUpload() { const c = uploadsToday() + 1; kvSet('yt_uploads', { day: ptDay(), count: c }); return c; }

async function download(url, dest) {
  const res = await safeFetch(url);
  if (!res.ok) throw new ApiError(`download ${res.status} for ${url}`, { transient: res.status >= 500 || res.status === 429 });
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  return buf.length;
}

function buildMeta(post) {
  const o = post.options.youtube || {};
  const isShort = post.type === 'reel' || post.type === 'short';
  let title = (o.title || post.caption.split('\n')[0] || 'Video').slice(0, 100);
  if (isShort && !/#shorts/i.test(title) && title.length <= 92) title += ' #shorts';
  const privacy = o.privacy || cfg.ytDefaultPrivacy;
  const status = { privacyStatus: privacy, selfDeclaredMadeForKids: !!o.made_for_kids, embeddable: true };
  if (o.publish_at) { status.privacyStatus = 'private'; status.publishAt = new Date(o.publish_at).toISOString(); }
  // AI label: the post's own choice first, then the workspace / account default; nothing is sent when neither is set
  const synthetic = o.synthetic != null ? !!o.synthetic : (cfg.ytSynthetic === true || cfg.ytSynthetic === false ? cfg.ytSynthetic : null);
  if (synthetic != null) status.containsSyntheticMedia = synthetic;
  const lang = o.language || cfg.ytLanguage || 'hi';
  return {
    snippet: {
      title, description: (o.description ?? post.caption ?? '').slice(0, 5000),
      tags: o.tags || [], categoryId: String(o.category_id || cfg.ytCategoryId),
      defaultLanguage: lang, defaultAudioLanguage: o.audio_language || o.language || cfg.ytAudioLanguage || lang,
    },
    status,
  };
}

const CHUNK = 8 * 1024 * 1024; // multiple of 256 KiB

async function resumableUpload(file, size, state) {
  // Ask server how much it already has (resume after crash / retry)
  let offset = 0;
  if (state.offset) {
    const r = await fetch(state.upload_url, { method: 'PUT', headers: { Authorization: 'Bearer ' + (await accessToken()), 'Content-Range': `bytes */${size}` } });
    if (r.status === 200 || r.status === 201) return await r.json();
    if (r.status === 308) { const rg = r.headers.get('range'); offset = rg ? Number(rg.split('-')[1]) + 1 : 0; }
    else if (r.status === 404 || r.status === 410) { delete state.upload_url; throw new ApiError('upload session expired', { transient: true }); }
  }
  const fd = fs.openSync(file, 'r');
  try {
    while (offset < size) {
      const len = Math.min(CHUNK, size - offset);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, offset);
      const r = await fetch(state.upload_url, {
        method: 'PUT', body: buf,
        headers: { Authorization: 'Bearer ' + (await accessToken()), 'Content-Length': String(len), 'Content-Range': `bytes ${offset}-${offset + len - 1}/${size}` },
      });
      if (r.status === 200 || r.status === 201) return await r.json();
      if (r.status === 308) { const rg = r.headers.get('range'); offset = rg ? Number(rg.split('-')[1]) + 1 : offset + len; state.offset = offset; continue; }
      const t = await r.text();
      throw new ApiError(`YouTube upload ${r.status}: ${t.slice(0, 300)}`, { status: r.status, transient: r.status >= 500 || r.status === 429 });
    }
  } finally { fs.closeSync(fd); }
  throw new ApiError('upload ended without final response', { transient: true });
}

async function publish(post, state = {}) {
  if (!post.video_url) throw new ApiError('video_url missing');
  if (!['reel', 'short', 'long'].includes(post.type)) throw new ApiError('YouTube supports only video posts (reel/short/long)');
  const tmpDir = path.join(cfg.dataDir, 'tmp'); fs.mkdirSync(tmpDir, { recursive: true });
  const file = path.join(tmpDir, `yt_${post.id}.mp4`);
  try {
    if (!state.video_id) {
      if (!state.upload_url) {
        if (uploadsToday() >= cfg.ytDailyUploadLimit) throw new ApiError(`YouTube daily upload limit (${cfg.ytDailyUploadLimit}) reached – will retry`, { transient: true, code: 'quota' });
        await assertChannel();   // right channel for this workspace, before any upload
        const size = await download(post.video_url, file);
        const { res } = await api('POST', 'https://www.googleapis.com/upload/youtube/v3/videos', {
          query: { uploadType: 'resumable', part: 'snippet,status' }, json: buildMeta(post),
          headers: { 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(size) },
        });
        state.upload_url = res.headers.get('location'); state.size = size; state.offset = 0;
      }
      if (!fs.existsSync(file)) state.size = await download(post.video_url, file);
      const v = await resumableUpload(file, state.size, state);
      state.video_id = v.id; countUpload();
    }
    const o = post.options.youtube || {};
    const wantThumb = post.cover_url && (post.type === 'long' || o.set_thumbnail);
    if (wantThumb && !state.thumb_done) {
      try {
        const img = await safeFetch(post.cover_url); const buf = Buffer.from(await img.arrayBuffer());
        await api('POST', 'https://www.googleapis.com/upload/youtube/v3/thumbnails/set', { query: { videoId: state.video_id }, body: buf, headers: { 'Content-Type': img.headers.get('content-type') || 'image/jpeg' } });
        state.thumb_done = true;
      } catch (e) { state.thumb_error = e.message; } // channel may need phone verification for custom thumbnails
    }
    if (o.playlist_id && !state.playlist_done) {
      try {
        await api('POST', 'https://www.googleapis.com/youtube/v3/playlistItems', { query: { part: 'snippet' }, json: { snippet: { playlistId: o.playlist_id, resourceId: { kind: 'youtube#video', videoId: state.video_id } } } });
        state.playlist_done = true;
      } catch (e) { state.playlist_error = e.message; }
    }
    const isShort = post.type !== 'long';
    return { done: true, remote_id: state.video_id, permalink: isShort ? `https://youtube.com/shorts/${state.video_id}` : `https://youtu.be/${state.video_id}`, state };
  } finally {
    if (state.video_id && fs.existsSync(file)) fs.unlinkSync(file);
  }
}

function ymd(d) { return d.toISOString().slice(0, 10); }

async function analytics(videoId, publishedAt) {
  const start = ymd(new Date(Math.min(publishedAt || Date.now(), Date.now()) - 86400000));
  const end = ymd(new Date());
  const base = { ids: 'channel==MINE', startDate: start, endDate: end, filters: `video==${videoId}` };
  const out = {};
  const tryReport = async (q) => { try { return (await api('GET', 'https://youtubeanalytics.googleapis.com/v2/reports', { query: { ...base, ...q } })).body; } catch (e) { if (e.transient) throw e; return null; } };
  const r1 = await tryReport({ metrics: 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,likes,comments,shares,subscribersGained' });
  if (r1 && r1.rows && r1.rows[0]) r1.columnHeaders.forEach((h, i) => { out[h.name] = r1.rows[0][i]; });
  const r2 = await tryReport({ metrics: 'videoThumbnailImpressions,videoThumbnailImpressionsClickRate' });
  if (r2 && r2.rows && r2.rows[0]) r2.columnHeaders.forEach((h, i) => { out[h.name] = r2.rows[0][i]; });
  const r3 = await tryReport({ dimensions: 'elapsedVideoTimeRatio', metrics: 'audienceWatchRatio,relativeRetentionPerformance' });
  if (r3 && r3.rows) out.retention_curve = r3.rows.map(r => [r[0], r[1]]);
  return out;
}

async function mediaInsights(videoId, type, publishedAt) {
  const { body } = await api('GET', 'https://www.googleapis.com/youtube/v3/videos', { query: { part: 'statistics,contentDetails,status', id: videoId } });
  const v = (body.items || [])[0] || {};
  const s = v.statistics || {};
  const a = await analytics(videoId, publishedAt);
  const dur = isoDur(v.contentDetails && v.contentDetails.duration);
  // YouTube Analytics has no direct "3-sec skip"; approximate from retention curve (first point ≈ start).
  let early = null;
  if (a.retention_curve && dur) {
    const p = a.retention_curve.find(([ratio]) => ratio * dur >= 3);
    if (p) early = Math.max(0, Math.round((1 - p[1]) * 1000) / 10);
  }
  return {
    views: Number(s.viewCount ?? a.views ?? 0), reach: null,
    likes: Number(s.likeCount ?? 0), comments: Number(s.commentCount ?? 0), shares: a.shares ?? null, saves: null,
    follows: a.subscribersGained ?? null,
    avg_watch_sec: a.averageViewDuration ?? null, avg_view_pct: a.averageViewPercentage ?? null,
    total_watch_sec: a.estimatedMinutesWatched != null ? a.estimatedMinutesWatched * 60 : null,
    impressions: a.videoThumbnailImpressions ?? null, ctr: a.videoThumbnailImpressionsClickRate ?? null,
    skip_rate_3s: early, retention_curve: a.retention_curve || null, duration_sec: dur,
    privacy: v.status && v.status.privacyStatus, upload_status: v.status && v.status.uploadStatus,
    raw: { statistics: s, analytics: { ...a, retention_curve: undefined } },
  };
}

function isoDur(d) {
  if (!d) return null;
  const m = d.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/); if (!m) return null;
  return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
}

async function account() {
  const { body } = await api('GET', 'https://www.googleapis.com/youtube/v3/channels', { query: { part: 'statistics,snippet', mine: 'true' } });
  const c = (body.items || [])[0] || {};
  return { followers: Number((c.statistics || {}).subscriberCount || 0), views: Number((c.statistics || {}).viewCount || 0), name: c.snippet && c.snippet.title, channel_id: c.id || null };
}

async function comments(videoId) {
  const { body } = await api('GET', 'https://www.googleapis.com/youtube/v3/commentThreads', { query: { part: 'snippet,replies', videoId, maxResults: 50, order: 'time' } });
  const out = [];
  for (const t of body.items || []) {
    const top = t.snippet.topLevelComment;
    out.push({ remote_id: top.id, author: top.snippet.authorDisplayName, text: top.snippet.textOriginal, created_at: Date.parse(top.snippet.publishedAt), parent_remote_id: null });
    for (const r of (t.replies && t.replies.comments) || []) out.push({ remote_id: r.id, author: r.snippet.authorDisplayName, text: r.snippet.textOriginal, created_at: Date.parse(r.snippet.publishedAt), parent_remote_id: top.id });
  }
  return out;
}

const reply = (parentId, text) => api('POST', 'https://www.googleapis.com/youtube/v3/comments', { query: { part: 'snippet' }, json: { snippet: { parentId, textOriginal: text } } }).then(r => r.body);

// ---- editing a published video (title, description, tags, privacy, thumbnail, playlist) ----
async function updateVideo(videoId, { title, description, tags, privacy } = {}) {
  await assertChannel();
  const { body } = await api('GET', 'https://www.googleapis.com/youtube/v3/videos', { query: { part: 'snippet,status', id: videoId } });
  const v = (body.items || [])[0]; if (!v) throw new ApiError('video not found on this channel');
  const sn = { title: v.snippet.title, description: v.snippet.description, tags: v.snippet.tags, categoryId: v.snippet.categoryId, defaultLanguage: v.snippet.defaultLanguage };
  if (title !== undefined) sn.title = String(title).slice(0, 100);
  if (description !== undefined) sn.description = String(description).slice(0, 5000);
  if (tags !== undefined) sn.tags = tags;
  const json = { id: videoId, snippet: sn }; let part = 'snippet';
  if (privacy) { json.status = { privacyStatus: privacy, selfDeclaredMadeForKids: !!(v.status && v.status.selfDeclaredMadeForKids) }; part += ',status'; }
  const r = await api('PUT', 'https://www.googleapis.com/youtube/v3/videos', { query: { part }, json });
  return { id: videoId, title: r.body.snippet && r.body.snippet.title, privacy: r.body.status && r.body.status.privacyStatus };
}
async function setThumbnail(videoId, imageUrl) {
  await assertChannel();
  const img = await safeFetch(imageUrl); const buf = Buffer.from(await img.arrayBuffer());
  await api('POST', 'https://www.googleapis.com/upload/youtube/v3/thumbnails/set', { query: { videoId }, body: buf, headers: { 'Content-Type': img.headers.get('content-type') || 'image/jpeg' } });
  return { id: videoId, thumbnail: 'set' };
}
async function playlists() {
  const { body } = await api('GET', 'https://www.googleapis.com/youtube/v3/playlists', { query: { part: 'snippet,contentDetails,status', mine: 'true', maxResults: 50 } });
  return (body.items || []).map(p => ({ id: p.id, title: p.snippet.title, videos: p.contentDetails.itemCount, privacy: p.status && p.status.privacyStatus }));
}
async function createPlaylist(title, privacy = 'public', description = '') {
  await assertChannel();
  const { body } = await api('POST', 'https://www.googleapis.com/youtube/v3/playlists', { query: { part: 'snippet,status' }, json: { snippet: { title: String(title).slice(0, 150), description }, status: { privacyStatus: privacy } } });
  return { id: body.id, title: body.snippet && body.snippet.title };
}
async function addToPlaylist(videoId, playlistId) {
  await assertChannel();
  await api('POST', 'https://www.googleapis.com/youtube/v3/playlistItems', { query: { part: 'snippet' }, json: { snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } } } });
  return { id: videoId, playlist: playlistId };
}

module.exports = { buildMeta, assertChannel, myChannelId, _tokenCache: tokenCache, updateVideo, setThumbnail, playlists, createPlaylist, addToPlaylist, publish, mediaInsights, account, comments, reply, uploadsToday, accessToken, sleep, api, isoDur };
