// Overview per workspace: only that workspace's posts/views and followers; "All" stays as before
process.env.DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/cp-ov-');
const R = require('path').resolve(__dirname, '../src') + '/'; const assert = require('assert');
const { db, now } = require(R + 'db'); const svc = require(R + 'service');
const mk = (account, ext, views) => {
  const id = db.prepare("INSERT INTO posts(ext_id,type,caption,scheduled_at,status,account,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run(ext, 'reel', 'x', now(), 'posted', account, now(), now()).lastInsertRowid;
  const t = db.prepare("INSERT INTO targets(post_id,platform,status,remote_id,posted_at) VALUES(?,?,?,?,?)").run(id, 'instagram', 'posted', 'r' + ext, now()).lastInsertRowid;
  db.prepare('INSERT INTO stats(target_id,collected_at,metrics) VALUES(?,?,?)').run(t, now(), JSON.stringify({ views }));
};
mk(null, 'main1', 100); mk('ws:4', 'hl1', 7); mk('ws:4', 'hl2', 3); mk('ws:2', 'dk1', 50);
const day = new Date().toISOString().slice(0, 10);
db.prepare("INSERT INTO account_stats(day,platform,followers) VALUES(?,?,?)").run(day, 'instagram', 900);
db.prepare("INSERT INTO account_stats_ws(day,account,platform,followers) VALUES(?,?,?,?)").run(day, 'ws:4', 'youtube', 42);
let o = svc.overview();
assert.strictEqual(o.views_30d, 160); assert.strictEqual(o.followers[0].followers, 900);
o = svc.overview({ account: 'ws:4' });
assert.strictEqual(o.posts_30d, 2); assert.strictEqual(o.views_30d, 10); assert.deepStrictEqual(o.followers.map(f => [f.platform, f.followers]), [['youtube', 42]]);
assert.strictEqual(o.growth.length, 1); assert.strictEqual(o.account, 'ws:4');
o = svc.overview({ account: 'ws:2' }); assert.strictEqual(o.views_30d, 50); assert.strictEqual(o.followers.length, 0);
console.log('✓ overview per workspace (posts, views, followers, growth); All unchanged');
