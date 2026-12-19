'use strict';
/*
 * LinkedIn Posts API. Personal profile: "Share on LinkedIn" product (w_member_social) – self-serve.
 * Company page posting + reading/replying comments: Community Management API (needs LinkedIn approval,
 * then LINKEDIN_AUTHOR_URN=urn:li:organization:<id>).
 * Member access tokens last ~60 days; the dashboard/report warns before expiry (run scripts/linkedin-auth.js again).
 */
const cfg = require('../config');
const { request, download, ApiError } = require('./http');

const API = 'https://api.linkedin.com/rest';
const H = () => ({ Authorization: 'Bearer ' + cfg.linkedinToken, 'LinkedIn-Version': cfg.linkedinVersion, 'X-Restli-Protocol-Version': '2.0.0' });
const isOrg = () => cfg.linkedinAuthor.startsWith('urn:li:organization:');

async function uploadImage(url) {
  const init = await request('POST', `${API}/images`, { query: { action: 'initializeUpload' }, headers: H(), json: { initializeUploadRequest: { owner: cfg.linkedinAuthor } } });
  const { buf } = await download(url);
  const r = await fetch(init.value.uploadUrl, { method: 'PUT', headers: { Authorization: 'Bearer ' + cfg.linkedinToken }, body: buf });
  if (!r.ok) throw new ApiError(`LinkedIn image upload ${r.status}`, { transient: r.status >= 500 });
  return init.value.image;
}

async function uploadVideo(url) {
  const { buf } = await download(url);
  const init = await request('POST', `${API}/videos`, { query: { action: 'initializeUpload' }, headers: H(), json: { initializeUploadRequest: { owner: cfg.linkedinAuthor, fileSizeBytes: buf.length, uploadCaptions: false, uploadThumbnail: false } } });
  const v = init.value;
  const etags = [];
  for (const part of v.uploadInstructions) {
    const chunk = buf.subarray(part.firstByte, part.lastByte + 1);
    const r = await fetch(part.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: chunk });
    if (!r.ok) throw new ApiError(`LinkedIn video part ${r.status}`, { transient: r.status >= 500 });
    etags.push(r.headers.get('etag'));
  }
  await request('POST', `${API}/videos`, { query: { action: 'finalizeUpload' }, headers: H(), json: { finalizeUploadRequest: { video: v.video, uploadToken: v.uploadToken || '', uploadedPartIds: etags } } });
  return v.video;
}

async function publish(post, state = {}) {
  if (cfg.linkedinTokenExpires && Date.now() > cfg.linkedinTokenExpires) throw new ApiError('LinkedIn token expired – run scripts/linkedin-auth.js again');
  const o = post.options.linkedin || {};
  const text = (o.caption ?? post.caption ?? '').slice(0, 3000);
  if (!state.media && !state.noMedia) {
    if (['reel', 'short', 'long'].includes(post.type) && post.video_url) state.media = await uploadVideo(post.video_url);
    else if (post.images[0] || post.cover_url) state.media = await uploadImage(post.images[0] || post.cover_url);
    else state.noMedia = true;
  }
  const body = {
    author: cfg.linkedinAuthor, commentary: text, visibility: 'PUBLIC',
    distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false,
  };
  if (state.media) body.content = { media: { id: state.media, ...(o.title ? { title: o.title } : {}) } };
  const { res } = await request('POST', `${API}/posts`, { headers: H(), json: body, expect: 'response' });
  const id = res.headers.get('x-restli-id') || res.headers.get('x-linkedin-id');
  return { done: true, remote_id: id, permalink: id ? `https://www.linkedin.com/feed/update/${id}/` : null, state };
}

async function mediaInsights(urn) {
  if (!isOrg()) return { raw: { note: 'post stats need the Community Management API (company page)' } };
  const s = await request('GET', `${API}/socialMetadata/${encodeURIComponent(urn)}`, { headers: H() }).catch(() => ({}));
  const reactions = Object.values(s.reactionSummaries || {}).reduce((a, r) => a + (r.count || 0), 0);
  return { views: null, likes: reactions || null, comments: s.commentSummary ? s.commentSummary.count : null, shares: null, raw: s };
}

async function comments(urn) {
  if (!isOrg()) return [];
  const r = await request('GET', `${API}/socialActions/${encodeURIComponent(urn)}/comments`, { headers: H() });
  return (r.elements || []).map(c => ({ remote_id: c.$URN || c.id, author: c.actor, text: (c.message || {}).text || '', created_at: (c.created || {}).time, parent_remote_id: c.parentComment || null, _object: urn }));
}

async function reply(commentUrn, message, ctx = {}) {
  const object = ctx.media_remote_id;
  return request('POST', `${API}/socialActions/${encodeURIComponent(object)}/comments`, { headers: H(), json: { actor: cfg.linkedinAuthor, object, message: { text: message }, parentComment: commentUrn } });
}

async function account() {
  if (isOrg()) {
    const id = cfg.linkedinAuthor.split(':').pop();
    const r = await request('GET', `${API}/networkSizes/${encodeURIComponent(cfg.linkedinAuthor)}`, { headers: H(), query: { edgeType: 'COMPANY_FOLLOWED_BY_MEMBER' } }).catch(() => ({}));
    return { followers: r.firstDegreeSize ?? null, name: 'organization ' + id };
  }
  const me = await request('GET', 'https://api.linkedin.com/v2/userinfo', { headers: { Authorization: 'Bearer ' + cfg.linkedinToken } });
  return { followers: null, name: me.name };
}

module.exports = { publish, mediaInsights, comments, reply, account, types: ['post', 'reel', 'short', 'long', 'carousel'] };
