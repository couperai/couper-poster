// YouTube per workspace: access tokens are cached per refresh token, and nothing is uploaded or changed when the
// token's channel (channels?mine=true) is not the workspace's channel. Regression for ws:4 (Hidden Ledger) videos
// that went to the @couper_ai channel because one global token cache was shared by every workspace.
process.env.DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/cp-yt-');
process.env.GOOGLE_CLIENT_ID = 'cid'; process.env.GOOGLE_CLIENT_SECRET = 'csec'; process.env.YT_REFRESH_TOKEN = 'RT_main';
const R = require('path').resolve(__dirname, '../src') + '/'; const assert = require('assert');
const CH = { AT_RT_main: { id: 'UC_MAIN', title: 'Couper Ai' }, AT_RT_hidden: { id: 'UC_HIDDEN', title: 'Hidden Ledger' } };
const calls = []; let tokenRefreshes = 0;
global.fetch = async (url, opt = {}) => {
  const u = String(url); calls.push(u);
  const reply = (status, body) => ({ ok: status < 400, status, headers: new Map(), json: async () => body, text: async () => JSON.stringify(body) });
  if (u.startsWith('https://oauth2.googleapis.com/token')) { tokenRefreshes++; const rt = new URLSearchParams(String(opt.body)).get('refresh_token'); return reply(200, { access_token: 'AT_' + rt, expires_in: 3600 }); }
  if (u.startsWith('https://www.googleapis.com/youtube/v3/channels')) {
    const c = CH[String((opt.headers || {}).Authorization || '').replace('Bearer ', '')];
    return reply(200, { items: c ? [{ id: c.id, snippet: { title: c.title }, statistics: { subscriberCount: '10', viewCount: '99' } }] : [] });
  }
  if (u.includes('/upload/youtube/')) return reply(500, { error: { message: 'upload must not be reached in this test' } });
  return reply(404, {});
};
const cfg = require(R + 'config'); const { hooks } = require(R + 'plugins'); const { runAs } = require(R + 'accountctx');
const yt = require(R + 'platforms/youtube');
const G = { googleClientId: 'cid', googleClientSecret: 'csec' };
hooks.accountCreds = async a => ({
  'ws:4': { ...G, ytRefreshToken: 'RT_hidden', ytChannelId: 'UC_HIDDEN' },
  'ws:5': { ...G, ytRefreshToken: 'RT_main', ytChannelId: 'UC_HIDDEN' },     // token of the wrong channel
  'ws:6': { ...G, ytRefreshToken: 'RT_hidden', ytChannelId: '' },            // channel id missing
}[a] || null);
const tool = (s, name) => s._registeredTools[name].handler;
(async () => {
  // 1) main (.env) token first, so a shared cache would hand it to the workspace
  assert.strictEqual(await yt.accessToken(), 'AT_RT_main');
  assert.strictEqual(await runAs('ws:4', () => yt.accessToken()), 'AT_RT_hidden');
  assert.strictEqual(await yt.accessToken(), 'AT_RT_main');
  assert.strictEqual(tokenRefreshes, 2, 'each refresh token cached on its own');
  // 2) workspace_stats for ws:4 shows the Hidden Ledger channel
  const s4 = require(R + 'mcp/tools').buildServer({ account: 'ws:4' });
  const out = JSON.parse((await tool(s4, 'workspace_stats')({ days: 30 })).content[0].text);
  assert.strictEqual(out.followers.youtube.name, 'Hidden Ledger', JSON.stringify(out));
  assert.strictEqual(out.followers.youtube.channel_id, 'UC_HIDDEN');
  const sMain = await yt.account(); assert.strictEqual(sMain.name, 'Couper Ai');
  // 3) right channel passes; wrong channel and missing channel id stop before any upload
  assert.strictEqual(await runAs('ws:4', () => yt.assertChannel()), 'UC_HIDDEN');
  const post = { id: 777, type: 'short', video_url: 'https://example.com/v.mp4', options: {}, caption: 'x' };
  await assert.rejects(runAs('ws:5', () => yt.publish(post, {})), e => e.code === 'wrong_channel' && /UC_MAIN/.test(e.message));
  await assert.rejects(runAs('ws:6', () => yt.publish(post, {})), e => e.code === 'wrong_channel');
  await assert.rejects(runAs('ws:5', () => yt.updateVideo('vid1', { title: 'x' })), e => e.code === 'wrong_channel');
  assert.ok(!calls.some(u => u.includes('/upload/youtube/') || u.includes('example.com/v.mp4')), 'nothing uploaded or downloaded');
  // 4) .env account without YT_CHANNEL_ID keeps working as before; with it set, it is checked too
  assert.strictEqual(await yt.assertChannel(), null);
  await assert.rejects(cfg.withAccount({ ytChannelId: 'UC_OTHER' }, () => yt.assertChannel()), e => e.code === 'wrong_channel');
  console.log('✓ YouTube: token cache per refresh token; ws:4 workspace_stats = Hidden Ledger; wrong or missing channel stops the upload');
  process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
