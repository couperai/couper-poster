'use strict';
// Bluesky (AT Protocol): text posts with an image (≤ ~950 KB) or a link card. Free, open API, app password login.
const cfg = require('../config');
const { request, download, ApiError } = require('./http');

let session = null;
async function login() {
  if (session && Date.now() < session.exp) return session;
  const s = await request('POST', `${cfg.blueskyService}/xrpc/com.atproto.server.createSession`, { json: { identifier: cfg.blueskyHandle, password: cfg.blueskyAppPassword } });
  session = { jwt: s.accessJwt, did: s.did, exp: Date.now() + 60 * 60000 };
  return session;
}
const H = s => ({ Authorization: 'Bearer ' + s.jwt });

// link facets so URLs/hashtags are clickable
function facets(text) {
  const out = []; const enc = new TextEncoder();
  const re = /(https?:\/\/[^\s]+)|(#[\p{L}\p{N}_]+)/gu; let m;
  while ((m = re.exec(text))) {
    const start = enc.encode(text.slice(0, m.index)).length, end = start + enc.encode(m[0]).length;
    out.push({ index: { byteStart: start, byteEnd: end }, features: [m[1] ? { $type: 'app.bsky.richtext.facet#link', uri: m[1] } : { $type: 'app.bsky.richtext.facet#tag', tag: m[2].slice(1) }] });
  }
  return out;
}

async function publish(post, state = {}) {
  const s = await login();
  const o = post.options.bluesky || {};
  let text = (o.caption ?? post.caption ?? '');
  if ([...text].length > 300) text = [...text].slice(0, 297).join('') + '…';
  const record = { $type: 'app.bsky.feed.post', text, createdAt: new Date().toISOString(), langs: [o.lang || 'hi'] };
  const f = facets(text); if (f.length) record.facets = f;
  const img = post.images[0] || post.cover_url;
  if (img) {
    const { buf, type } = await download(img);
    if (buf.length <= 950 * 1024) {
      const blob = await request('POST', `${cfg.blueskyService}/xrpc/com.atproto.repo.uploadBlob`, { headers: { ...H(s), 'Content-Type': type || 'image/jpeg' }, body: buf });
      record.embed = { $type: 'app.bsky.embed.images', images: [{ alt: (post.caption || '').split('\n')[0].slice(0, 300), image: blob.blob }] };
    }
  }
  if (!record.embed && (o.link || post.video_url)) {
    record.embed = { $type: 'app.bsky.embed.external', external: { uri: o.link || post.video_url, title: (post.caption || '').split('\n')[0].slice(0, 100), description: '' } };
  }
  const r = await request('POST', `${cfg.blueskyService}/xrpc/com.atproto.repo.createRecord`, { headers: H(s), json: { repo: s.did, collection: 'app.bsky.feed.post', record } });
  const rkey = r.uri.split('/').pop();
  return { done: true, remote_id: r.uri, permalink: `https://bsky.app/profile/${cfg.blueskyHandle}/post/${rkey}`, state };
}

async function mediaInsights(uri) {
  const s = await login();
  const r = await request('GET', `${cfg.blueskyService}/xrpc/app.bsky.feed.getPosts`, { headers: H(s), query: { uris: uri } }).catch(() => ({ posts: [] }));
  const p = (r.posts || [])[0] || {};
  return { views: null, likes: p.likeCount ?? null, comments: p.replyCount ?? null, shares: (p.repostCount || 0) + (p.quoteCount || 0), raw: {} };
}
async function account() {
  const s = await login();
  const r = await request('GET', `${cfg.blueskyService}/xrpc/app.bsky.actor.getProfile`, { headers: H(s), query: { actor: s.did } });
  return { followers: r.followersCount ?? null, name: r.handle };
}

module.exports = { publish, mediaInsights, account, types: ['post', 'reel', 'short', 'long', 'carousel'] };
