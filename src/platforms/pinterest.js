'use strict';
/*
 * Pinterest API v5: image and video Pins on a board. Free. New apps get "Trial" access where Pins stay private
 * (sandbox); public Pins need "Standard" access (Pinterest asks for a short demo video).
 */
const cfg = require('../config');
const { request, download, ApiError } = require('./http');
const { kvGet, kvSet } = require('../db');

const API = 'https://api.pinterest.com/v5';
async function token() {
  const c = kvGet('pinterest_token', null);
  if (c && Date.now() < c.exp - 120000) return c.token;
  const basic = Buffer.from(`${cfg.pinterestClientId}:${cfg.pinterestClientSecret}`).toString('base64');
  const b = await request('POST', `${API}/oauth/token`, { headers: { Authorization: 'Basic ' + basic }, form: { grant_type: 'refresh_token', refresh_token: cfg.pinterestRefreshToken } });
  kvSet('pinterest_token', { token: b.access_token, exp: Date.now() + b.expires_in * 1000 });
  return b.access_token;
}
const H = async () => ({ Authorization: 'Bearer ' + (await token()) });

async function uploadVideo(url, state) {
  const reg = await request('POST', `${API}/media`, { headers: await H(), json: { media_type: 'video' } });
  const { buf } = await download(url);
  const fd = new FormData();
  for (const [k, v] of Object.entries(reg.upload_parameters || {})) fd.append(k, v);
  fd.append('file', new Blob([buf], { type: 'video/mp4' }), 'video.mp4');
  const up = await fetch(reg.upload_url, { method: 'POST', body: fd });
  if (!up.ok) throw new ApiError(`Pinterest video upload ${up.status}`, { transient: up.status >= 500 });
  state.media_id = reg.media_id;
}

async function publish(post, state = {}) {
  const o = post.options.pinterest || {};
  const isVideo = ['reel', 'short', 'long'].includes(post.type) && post.video_url;
  const body = {
    board_id: o.board_id || cfg.pinterestBoardId,
    title: (o.title || (post.options.youtube || {}).title || post.caption.split('\n')[0] || '').replace(/#\S+/g, '').trim().slice(0, 100),
    description: (o.description ?? post.caption ?? '').slice(0, 800),
    link: o.link || cfg.pinterestLink || undefined,
  };
  if (isVideo) {
    if (!state.media_id) await uploadVideo(post.video_url, state);
    const st = await request('GET', `${API}/media/${state.media_id}`, { headers: await H() });
    if (st.status === 'failed') throw new ApiError('Pinterest video processing failed');
    if (st.status !== 'succeeded') return { done: false, state };
    body.media_source = { source_type: 'video_id', media_id: state.media_id, cover_image_url: post.cover_url || undefined };
  } else {
    const img = post.images[0] || post.cover_url;
    if (!img) throw new ApiError('Pinterest needs an image or video');
    body.media_source = { source_type: 'image_url', url: img };
  }
  const r = await request('POST', `${API}/pins`, { headers: await H(), json: body });
  return { done: true, remote_id: r.id, permalink: `https://www.pinterest.com/pin/${r.id}/`, state };
}

async function mediaInsights(pinId, type, postedAt) {
  const d = t => new Date(t).toISOString().slice(0, 10);
  const r = await request('GET', `${API}/pins/${pinId}/analytics`, { headers: await H(), query: { start_date: d(Math.max(postedAt || Date.now(), Date.now() - 89 * 86400000)), end_date: d(Date.now()), metric_types: 'IMPRESSION,SAVE,PIN_CLICK,OUTBOUND_CLICK,VIDEO_MRC_VIEW' } }).catch(() => ({}));
  const s = (r.all && r.all.lifetime_metrics) || {};
  return { views: s.VIDEO_MRC_VIEW ?? s.IMPRESSION ?? null, impressions: s.IMPRESSION ?? null, saves: s.SAVE ?? null, clicks: s.PIN_CLICK ?? null, outbound_clicks: s.OUTBOUND_CLICK ?? null, raw: s };
}

async function account() {
  const r = await request('GET', `${API}/user_account`, { headers: await H() });
  return { followers: r.follower_count ?? null, name: r.username };
}
async function boards() { const r = await request('GET', `${API}/boards`, { headers: await H(), query: { page_size: 100 } }); return (r.items || []).map(b => ({ id: b.id, name: b.name })); }

module.exports = { publish, mediaInsights, account, boards, token, types: ['post', 'reel', 'short', 'long', 'carousel'] };
