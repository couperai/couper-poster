'use strict';
/*
 * Google Business Profile: local posts (updates/offers/events with photo + call-to-action) and reviews
 * (read + owner reply). Google must approve your Cloud project for the GBP APIs first (free, ~14 days).
 * Video reels are posted as a photo update (cover image) with a "Learn more" link to the video/page.
 */
const cfg = require('../config');
const { request, ApiError } = require('./http');
const { kvGet, kvSet } = require('../db');

// access tokens cached per refresh token (each workspace's Google Business login has its own)
const cache = new Map();
async function token() {
  const key = require('crypto').createHash('sha256').update(`${cfg.googleClientId}\n${cfg.gbpRefreshToken}`).digest('hex');
  const c = cache.get(key);
  if (c && Date.now() < c.exp - 60000) return c.token;
  const b = await request('POST', 'https://oauth2.googleapis.com/token', { form: { client_id: cfg.googleClientId, client_secret: cfg.googleClientSecret, refresh_token: cfg.gbpRefreshToken, grant_type: 'refresh_token' } });
  if (cache.size > 500) cache.clear();
  cache.set(key, { token: b.access_token, exp: Date.now() + b.expires_in * 1000 });
  return b.access_token;
}
const H = async () => ({ Authorization: 'Bearer ' + (await token()) });
const LOC = () => `https://mybusiness.googleapis.com/v4/accounts/${cfg.gbpAccountId}/locations/${cfg.gbpLocationId}`;

async function publish(post, state = {}) {
  const o = post.options.gbp || {};
  const img = post.images[0] || post.cover_url;
  const body = {
    languageCode: o.language || cfg.gbpLanguage,
    summary: (o.caption ?? post.caption ?? '').replace(/#\S+/g, '').trim().slice(0, 1500),
    topicType: o.topic_type || 'STANDARD',
  };
  if (img) body.media = [{ mediaFormat: 'PHOTO', sourceUrl: img }];
  const cta = o.cta_url || (['reel', 'short', 'long'].includes(post.type) ? (post.options.youtube_permalink || post.video_url) : null) || cfg.gbpDefaultCtaUrl;
  if (cta) body.callToAction = { actionType: o.cta_type || 'LEARN_MORE', url: cta };
  if (o.offer) { body.topicType = 'OFFER'; body.offer = o.offer; }
  if (o.event) { body.topicType = 'EVENT'; body.event = o.event; }
  if (!body.summary && !img) throw new ApiError('GBP post needs text or an image');
  const r = await request('POST', `${LOC()}/localPosts`, { headers: await H(), json: body });
  return { done: true, remote_id: r.name, permalink: r.searchUrl || null, state };
}

async function mediaInsights() { return { raw: { note: 'GBP local posts have no per-post stats via API' } }; }

// Reviews appear in the comment inbox (platform "gbp"); text starts with the star rating
const STARS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
async function accountComments() {
  const r = await request('GET', `${LOC()}/reviews`, { headers: await H(), query: { pageSize: 50, orderBy: 'updateTime desc' } });
  return (r.reviews || []).map(v => ({
    remote_id: v.name, author: (v.reviewer || {}).displayName || 'Google user', created_at: Date.parse(v.createTime),
    text: `★${STARS[v.starRating] || '?'} ${v.comment || ''}`.trim(), parent_remote_id: null, already_replied: !!v.reviewReply, media_remote_id: 'reviews',
  }));
}
async function reply(reviewName, text) {
  return request('PUT', `https://mybusiness.googleapis.com/v4/${reviewName}/reply`, { headers: await H(), json: { comment: text.slice(0, 4000) } });
}
async function account() {
  const c = kvGet('gbp_name', null);
  return { followers: null, name: c || 'Google Business Profile' };
}
async function locations() {
  const h = await H();
  const accs = await request('GET', 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts', { headers: h });
  const out = [];
  for (const a of accs.accounts || []) {
    const l = await request('GET', `https://mybusinessbusinessinformation.googleapis.com/v1/${a.name}/locations`, { headers: h, query: { readMask: 'name,title,storefrontAddress' } }).catch(() => ({}));
    for (const x of l.locations || []) out.push({ account: a.name.split('/')[1], location: x.name.split('/')[1], title: x.title });
  }
  if (out[0]) kvSet('gbp_name', out[0].title);
  return out;
}

module.exports = { publish, mediaInsights, accountComments, reply, account, locations, token, types: ['post', 'reel', 'short', 'long', 'carousel'] };
