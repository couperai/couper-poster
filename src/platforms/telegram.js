'use strict';
// Telegram channel posting via a bot that is admin of the channel. Free. Telegram fetches media by URL (≈20 MB max by URL).
const cfg = require('../config');
const { request } = require('./http');

const api = m => `https://api.telegram.org/bot${cfg.telegramChannelBotToken}/${m}`;

async function publish(post, state = {}) {
  const o = post.options.telegram || {};
  const caption = (o.caption ?? post.caption ?? '').slice(0, 1024);
  let r;
  if (['reel', 'short', 'long'].includes(post.type) && post.video_url) r = await request('POST', api('sendVideo'), { json: { chat_id: cfg.telegramChannelId, video: post.video_url, caption, supports_streaming: true } });
  else if (post.images.length > 1) r = await request('POST', api('sendMediaGroup'), { json: { chat_id: cfg.telegramChannelId, media: post.images.slice(0, 10).map((u, i) => ({ type: 'photo', media: u, ...(i === 0 ? { caption } : {}) })) } });
  else if (post.images[0] || post.cover_url) r = await request('POST', api('sendPhoto'), { json: { chat_id: cfg.telegramChannelId, photo: post.images[0] || post.cover_url, caption } });
  else r = await request('POST', api('sendMessage'), { json: { chat_id: cfg.telegramChannelId, text: (o.caption ?? post.caption ?? '').slice(0, 4096) } });
  const m = Array.isArray(r.result) ? r.result[0] : r.result;
  const ch = String(cfg.telegramChannelId).startsWith('@') ? cfg.telegramChannelId.slice(1) : null;
  return { done: true, remote_id: String(m.message_id), permalink: ch ? `https://t.me/${ch}/${m.message_id}` : null, state };
}
async function mediaInsights() { return { raw: { note: 'Telegram Bot API gives no per-post views' } }; }
async function account() {
  const r = await request('GET', api('getChatMemberCount'), { query: { chat_id: cfg.telegramChannelId } });
  return { followers: r.result ?? null, name: cfg.telegramChannelId };
}

module.exports = { publish, mediaInsights, account, types: ['post', 'reel', 'short', 'long', 'carousel', 'story'] };
