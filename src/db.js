'use strict';
const Database = require('better-sqlite3');
const cfg = require('./config');

const db = new Database(cfg.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ext_id TEXT UNIQUE,                 -- id from schedule file (e.g. d01_r3)
  source TEXT NOT NULL DEFAULT 'dashboard', -- schedule | dashboard | api
  type TEXT NOT NULL DEFAULT 'reel',  -- reel | short | long | post | carousel | story
  scheduled_at INTEGER NOT NULL,      -- unix ms
  video_url TEXT, cover_url TEXT, images TEXT,
  caption TEXT, topic TEXT, niche TEXT,
  options TEXT NOT NULL DEFAULT '{}', -- per-platform overrides (JSON)
  duration_sec REAL,
  status TEXT NOT NULL DEFAULT 'pending_approval', -- pending_approval | approved | publishing | done | partial | failed | cancelled
  created_at INTEGER NOT NULL, approved_at INTEGER, updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_posts_sched ON posts(status, scheduled_at);

CREATE TABLE IF NOT EXISTS targets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,             -- instagram | facebook | youtube
  status TEXT NOT NULL DEFAULT 'queued', -- queued | publishing | posted | failed | skipped | cancelled
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER,
  remote_id TEXT, permalink TEXT, error TEXT,
  state TEXT NOT NULL DEFAULT '{}',   -- resumable state (container ids etc.)
  posted_at INTEGER,
  UNIQUE(post_id, platform)
);

CREATE TABLE IF NOT EXISTS stats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_id INTEGER NOT NULL REFERENCES targets(id) ON DELETE CASCADE,
  collected_at INTEGER NOT NULL,
  metrics TEXT NOT NULL               -- normalised JSON
);
CREATE INDEX IF NOT EXISTS idx_stats_target ON stats(target_id, collected_at);

CREATE TABLE IF NOT EXISTS account_stats (
  day TEXT NOT NULL, platform TEXT NOT NULL,
  followers INTEGER, metrics TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY(day, platform)
);
-- the same daily follower snapshot, per workspace ("ws:3"); the .env account stays in account_stats
CREATE TABLE IF NOT EXISTS account_stats_ws (
  day TEXT NOT NULL, account TEXT NOT NULL, platform TEXT NOT NULL,
  followers INTEGER, metrics TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY(day, account, platform)
);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  platform TEXT NOT NULL, remote_id TEXT NOT NULL,
  media_remote_id TEXT, target_id INTEGER, parent_remote_id TEXT,
  author TEXT, text TEXT, created_at INTEGER,
  replied INTEGER NOT NULL DEFAULT 0, reply_text TEXT, reply_rule_id INTEGER, replied_at INTEGER,
  hidden INTEGER NOT NULL DEFAULT 0,
  UNIQUE(platform, remote_id)
);

CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  keyword TEXT NOT NULL, match TEXT NOT NULL DEFAULT 'contains', -- contains | exact | regex
  reply_text TEXT NOT NULL, dm_text TEXT, platforms TEXT NOT NULL DEFAULT 'instagram,facebook,youtube',
  channel TEXT NOT NULL DEFAULT 'both', -- comment | dm | both
  active INTEGER NOT NULL DEFAULT 1, hits INTEGER NOT NULL DEFAULT 0, created_at INTEGER
);

CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL,
  created_at INTEGER NOT NULL, last_used_at INTEGER, revoked INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL, level TEXT NOT NULL, kind TEXT NOT NULL, message TEXT NOT NULL, post_id INTEGER
);
CREATE INDEX IF NOT EXISTS idx_events_at ON events(at);

CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT);

`);
// migrations for older databases
try { db.exec("ALTER TABLE rules ADD COLUMN channel TEXT NOT NULL DEFAULT 'both'"); } catch { /* exists */ }
try { db.exec('ALTER TABLE posts ADD COLUMN account TEXT'); } catch { /* exists */ } // null = the .env account
try { db.exec('ALTER TABLE api_keys ADD COLUMN account TEXT'); } catch { /* exists */ } // set = key works only for that account (workspace)
try { db.exec('ALTER TABLE api_keys ADD COLUMN auto_publish INTEGER NOT NULL DEFAULT 0'); } catch { /* exists */ }
try { db.exec('ALTER TABLE comments ADD COLUMN account TEXT'); } catch { /* exists */ } // which workspace the comment came in on (null = main account) // 1 = this workspace key's posts skip dashboard approval

const now = () => Date.now();
const J = (s, d = {}) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };

function kvGet(key, d = null) { const r = db.prepare('SELECT value FROM kv WHERE key=?').get(key); return r ? J(r.value, d) : d; }
function kvSet(key, val) { db.prepare('INSERT INTO kv(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(val)); }

function event(level, kind, message, postId = null) {
  db.prepare('INSERT INTO events(at,level,kind,message,post_id) VALUES(?,?,?,?,?)').run(now(), level, kind, String(message).slice(0, 2000), postId);
}

function hydratePost(p) {
  if (!p) return p;
  p.options = J(p.options);
  p.images = J(p.images, []);
  p.targets = db.prepare('SELECT * FROM targets WHERE post_id=? ORDER BY id').all(p.id).map(t => ({ ...t, state: J(t.state) }));
  return p;
}

function getPost(id) { return hydratePost(db.prepare('SELECT * FROM posts WHERE id=?').get(id)); }

function listPosts({ from, to, status, limit = 200, account } = {}) {
  const w = []; const a = [];
  if (account) { w.push('account=?'); a.push(account); }
  if (from) { w.push('scheduled_at>=?'); a.push(from); }
  if (to) { w.push('scheduled_at<?'); a.push(to); }
  if (status) { w.push('status=?'); a.push(status); }
  const sql = `SELECT * FROM posts ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY scheduled_at DESC LIMIT ?`;
  return db.prepare(sql).all(...a, limit).map(hydratePost);
}

const { NAMES: PLATFORMS } = require('./platforms/names');
// default targets when a schedule item lists none: the classic three (others are opt-in per item or via DEFAULT_PLATFORMS)
const DEFAULT_PLATFORMS = (process.env.DEFAULT_PLATFORMS || 'instagram,facebook,youtube').split(',').map(s => s.trim()).filter(p => PLATFORMS.includes(p));

// Create or update a post + its platform targets. Posts already published are never touched.
function upsertPost(input, { source = 'dashboard' } = {}) {
  const t = now();
  const existing = input.ext_id ? db.prepare('SELECT * FROM posts WHERE ext_id=?').get(input.ext_id) : null;
  const platforms = (input.platforms && input.platforms.length ? input.platforms : DEFAULT_PLATFORMS).filter(p => PLATFORMS.includes(p));
  const row = {
    ext_id: input.ext_id || null, source, type: input.type || 'reel',
    scheduled_at: input.scheduled_at, video_url: input.video_url || null, cover_url: input.cover_url || null,
    images: JSON.stringify(input.images || []), caption: input.caption || '', topic: input.topic || null, niche: input.niche || null,
    options: JSON.stringify(input.options || {}), duration_sec: input.duration_sec || null,
    account: input.account ? String(input.account).slice(0, 120) : null,
  };
  return db.transaction(() => {
    let id;
    if (existing) {
      if (!['pending_approval', 'approved'].includes(existing.status)) return { id: existing.id, changed: false, reason: 'already ' + existing.status };
      db.prepare(`UPDATE posts SET type=@type, scheduled_at=@scheduled_at, video_url=@video_url, cover_url=@cover_url, images=@images,
        caption=@caption, topic=@topic, niche=@niche, options=@options, duration_sec=COALESCE(@duration_sec,duration_sec), updated_at=@t WHERE id=@id`).run({ ...row, t, id: existing.id });
      id = existing.id;
    } else {
      const status = input.forcePending ? 'pending_approval' : input.approved || cfg.autoApprove ? 'approved' : 'pending_approval';
      id = db.prepare(`INSERT INTO posts(ext_id,source,type,scheduled_at,video_url,cover_url,images,caption,topic,niche,options,duration_sec,account,status,created_at,approved_at,updated_at)
        VALUES(@ext_id,@source,@type,@scheduled_at,@video_url,@cover_url,@images,@caption,@topic,@niche,@options,@duration_sec,@account,@status,@t,@approved_at,@t)`).run({ ...row, status, t, approved_at: status === 'approved' ? t : null }).lastInsertRowid;
    }
    // sync targets (only queued ones may be removed)
    const cur = db.prepare('SELECT platform,status FROM targets WHERE post_id=?').all(id);
    for (const p of platforms) if (!cur.find(c => c.platform === p)) db.prepare('INSERT INTO targets(post_id,platform) VALUES(?,?)').run(id, p);
    for (const c of cur) if (!platforms.includes(c.platform) && c.status === 'queued') db.prepare('DELETE FROM targets WHERE post_id=? AND platform=?').run(id, c.platform);
    return { id: Number(id), changed: true, created: !existing };
  })();
}

function setPostStatus(id, status) {
  const extra = status === 'approved' ? ', approved_at=' + now() : '';
  db.prepare(`UPDATE posts SET status=?, updated_at=? ${extra} WHERE id=?`).run(status, now(), id);
}

module.exports = { db, now, J, kvGet, kvSet, event, getPost, listPosts, upsertPost, setPostStatus, hydratePost, PLATFORMS };
