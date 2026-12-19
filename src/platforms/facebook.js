'use strict';
// Facebook Page: Reels, long video, photo post, multi-photo post, stories + insights + comments.
const cfg = require('../config');
const g = require('./graph');

const T = () => cfg.fbPageToken;
const PAGE = () => cfg.fbPageId;

async function hostedUpload(videoId, fileUrl) {
  const res = await fetch(`https://rupload.facebook.com/video-upload/${cfg.graphVersion}/${videoId}`, {
    method: 'POST', headers: { Authorization: `OAuth ${T()}`, file_url: fileUrl },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false || body.error) throw new g.ApiError('FB upload failed: ' + JSON.stringify(body.error || body).slice(0, 300), { transient: res.status >= 500 });
  return body;
}

// Reels / video stories use the same 3-phase flow.
async function threePhase(edge, fileUrl, finishParams, state) {
  if (!state.video_id) {
    const s = await g.post(`/${PAGE()}/${edge}`, { upload_phase: 'start' }, { token: T() });
    state.video_id = s.video_id;
  }
  if (!state.uploaded) { await hostedUpload(state.video_id, fileUrl); state.uploaded = true; }
  if (!state.finished) {
    const f = await g.post(`/${PAGE()}/${edge}`, { upload_phase: 'finish', video_id: state.video_id, ...finishParams }, { token: T() });
    state.finished = true; state.post_id = f.post_id || state.post_id;
  }
  return state;
}

async function videoStatus(videoId) {
  const r = await g.get('/' + videoId, { fields: 'status,permalink_url,post_id' }, { token: T() });
  return r;
}

async function publish(post, state = {}) {
  const o = post.options.facebook || {};
  const caption = o.caption ?? post.caption ?? '';
  const type = post.type;

  if (['reel', 'short'].includes(type) || (type === 'long' && o.as_reel)) {
    if (!post.video_url) throw new g.ApiError('video_url missing');
    await threePhase('video_reels', post.video_url, { video_state: 'PUBLISHED', description: caption, title: o.title }, state);
    const st = await videoStatus(state.video_id).catch(() => ({}));
    const phase = st.status && st.status.video_status;
    if (phase === 'error') throw new g.ApiError('FB reel processing error: ' + JSON.stringify(st.status).slice(0, 300));
    return { done: true, remote_id: state.video_id, permalink: st.permalink_url ? (st.permalink_url.startsWith('http') ? st.permalink_url : 'https://www.facebook.com' + st.permalink_url) : `https://www.facebook.com/reel/${state.video_id}`, state };
  }
  if (type === 'long') {
    const r = await g.post(`/${PAGE()}/videos`, { file_url: post.video_url, description: caption, title: o.title || (post.options.youtube || {}).title }, { token: T() });
    return { done: true, remote_id: r.id, permalink: `https://www.facebook.com/${PAGE()}/videos/${r.id}`, state };
  }
  if (type === 'story') {
    if (post.video_url) {
      await threePhase('video_stories', post.video_url, {}, state);
      return { done: true, remote_id: state.post_id || state.video_id, permalink: null, state };
    }
    const img = post.images[0] || post.cover_url;
    if (!state.photo_id) state.photo_id = (await g.post(`/${PAGE()}/photos`, { url: img, published: false }, { token: T() })).id;
    const r = await g.post(`/${PAGE()}/photo_stories`, { photo_id: state.photo_id }, { token: T() });
    return { done: true, remote_id: r.post_id || state.photo_id, permalink: null, state };
  }
  if (type === 'post' || type === 'text') {
    const img = post.images[0] || post.cover_url;
    const r = img ? await g.post(`/${PAGE()}/photos`, { url: img, caption }, { token: T() })
      : await g.post(`/${PAGE()}/feed`, { message: caption, link: o.link }, { token: T() });
    const id = r.post_id || r.id;
    return { done: true, remote_id: id, permalink: `https://www.facebook.com/${id}`, state };
  }
  if (type === 'carousel') {
    state.photos = state.photos || [];
    for (let i = state.photos.length; i < post.images.length; i++) {
      state.photos.push((await g.post(`/${PAGE()}/photos`, { url: post.images[i], published: false }, { token: T() })).id);
    }
    const params = { message: caption };
    state.photos.forEach((id, i) => { params[`attached_media[${i}]`] = { media_fbid: id }; });
    const r = await g.post(`/${PAGE()}/feed`, params, { token: T() });
    return { done: true, remote_id: r.id, permalink: `https://www.facebook.com/${r.id}`, state };
  }
  throw new g.ApiError('unsupported type for facebook: ' + type);
}

const VIDEO_METRICS = ['blue_reels_play_count', 'fb_reels_total_plays', 'fb_reels_replay_count', 'post_impressions_unique',
  'post_video_avg_time_watched', 'post_video_view_time', 'post_video_followers', 'post_video_social_actions', 'post_video_retention_graph'];

async function mediaInsights(remoteId, type) {
  let raw = {};
  const isVideo = ['reel', 'short', 'long'].includes(type);
  if (isVideo) raw = await g.insightsTolerant(`/${remoteId}/video_insights`, VIDEO_METRICS, {}, T());
  let social = {};
  try {
    const st = isVideo ? await videoStatus(remoteId) : {};
    const pid = (st && st.post_id) || remoteId;
    const r = await g.get('/' + pid, { fields: 'reactions.summary(true).limit(0),comments.summary(true).limit(0),shares' }, { token: T() });
    social = { likes: r.reactions && r.reactions.summary.total_count, comments: r.comments && r.comments.summary.total_count, shares: r.shares && r.shares.count };
  } catch (e) { if (e.transient) throw e; }
  const sa = raw.post_video_social_actions || {};
  const retention = raw.post_video_retention_graph && typeof raw.post_video_retention_graph === 'object'
    // Meta returns ~40 buckets across the video; convert to [ratioOfVideo, fractionStillWatching]
    ? (() => { const e = Object.entries(raw.post_video_retention_graph).map(([k, v]) => [Number(k), Number(v)]).sort((a, b) => a[0] - b[0]); const max = e.length ? e[e.length - 1][0] || 1 : 1; return e.map(([k, v]) => [k / max, v]); })() : null;
  return {
    views: raw.blue_reels_play_count ?? raw.fb_reels_total_plays ?? null,
    reach: raw.post_impressions_unique ?? null,
    likes: social.likes ?? null,
    comments: social.comments ?? sa.COMMENT ?? null,
    shares: social.shares ?? sa.SHARE ?? null,
    saves: null,
    follows: raw.post_video_followers ?? null,
    avg_watch_sec: raw.post_video_avg_time_watched != null ? raw.post_video_avg_time_watched / 1000 : null,
    total_watch_sec: raw.post_video_view_time != null ? raw.post_video_view_time / 1000 : null,
    retention_curve: retention, // [[secondOrBucket, fractionStillWatching], ...]
    raw,
  };
}

async function account() {
  const r = await g.get('/' + PAGE(), { fields: 'followers_count,fan_count,name' }, { token: T() });
  return { followers: r.followers_count ?? r.fan_count, name: r.name };
}

async function comments(objectId) {
  const r = await g.get(`/${objectId}/comments`, { fields: 'id,message,from,created_time,parent{id}', filter: 'stream', limit: 50 }, { token: T() });
  return (r.data || []).map(c => ({ remote_id: c.id, author: c.from ? c.from.name : 'user', text: c.message, created_at: Date.parse(c.created_time), parent_remote_id: c.parent ? c.parent.id : null, author_id: c.from && c.from.id }));
}

const reply = (commentId, message) => g.post(`/${commentId}/comments`, { message }, { token: T() });
const privateReply = (commentId, text) => g.post(`/${PAGE()}/messages`, { recipient: { comment_id: commentId }, message: { text } }, { token: T() });
const hideComment = (commentId, hide = true) => g.post('/' + commentId, { is_hidden: hide }, { token: T() });

module.exports = { publish, mediaInsights, account, comments, reply, privateReply, hideComment, videoStatus };
