// YouTube language + AI label: account/workspace defaults, post overrides; old behaviour (hi, no label) unchanged
process.env.DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/cp-ytl-');
delete process.env.YT_LANGUAGE; delete process.env.YT_SYNTHETIC;
const R = require('path').resolve(__dirname, '../src') + '/'; const assert = require('assert');
const cfg = require(R + 'config'); const { buildMeta } = require(R + 'platforms/youtube');
const post = (yt = {}) => ({ type: 'video', caption: 'Hello\nworld', options: { youtube: yt } });
// 1) default (.env account, no settings): Hindi, no AI label sent – same as before
let m = buildMeta(post());
assert.strictEqual(m.snippet.defaultLanguage, 'hi'); assert.strictEqual(m.snippet.defaultAudioLanguage, 'hi'); assert.ok(!('containsSyntheticMedia' in m.status));
// 2) workspace like Hidden Ledger: en-US + AI label on
cfg.withAccount({ __account: 'ws:4', ytLanguage: 'en-US', ytSynthetic: true }, () => {
  const w = buildMeta(post());
  assert.strictEqual(w.snippet.defaultLanguage, 'en-US'); assert.strictEqual(w.snippet.defaultAudioLanguage, 'en-US'); assert.strictEqual(w.status.containsSyntheticMedia, true);
  // a single post can still choose otherwise
  const o = buildMeta(post({ language: 'hi', synthetic: false }));
  assert.strictEqual(o.snippet.defaultLanguage, 'hi'); assert.strictEqual(o.status.containsSyntheticMedia, false);
});
// 3) another workspace without its own setting keeps the account default
cfg.withAccount({ __account: 'ws:1' }, () => { const w = buildMeta(post()); assert.strictEqual(w.snippet.defaultLanguage, 'hi'); assert.ok(!('containsSyntheticMedia' in w.status)); });
// 4) separate audio language
m = buildMeta(post({ language: 'en-US', audio_language: 'hi' })); assert.strictEqual(m.snippet.defaultLanguage, 'en-US'); assert.strictEqual(m.snippet.defaultAudioLanguage, 'hi');
console.log('✓ YouTube language + AI label per workspace; default stays hi with no label; posts can override');
