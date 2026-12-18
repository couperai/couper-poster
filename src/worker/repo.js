'use strict';
// Git sync for the public media repo (reels/, thumbs/, schedule/, stats/). Uses a deploy key – never a token in URLs.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const cfg = require('../config');
const log = require('../log');

function env() {
  const e = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  if (cfg.gitSshKey) e.GIT_SSH_COMMAND = `ssh -i ${cfg.gitSshKey} -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new`;
  return e;
}
function git(args, opts = {}) {
  return execFileSync('git', args, { cwd: cfg.mediaRepoDir, env: env(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000, ...opts }).trim();
}

function ensureClone() {
  if (!cfg.mediaRepoSsh) return false;
  if (fs.existsSync(path.join(cfg.mediaRepoDir, '.git'))) return true;
  fs.mkdirSync(path.dirname(cfg.mediaRepoDir), { recursive: true });
  log.info('cloning media repo…');
  // shallow + blob filter + sparse checkout: only schedule/ and stats/ are downloaded, never the videos
  execFileSync('git', ['clone', '--depth', '1', '--filter=blob:none', '--no-checkout', '--branch', cfg.mediaRepoBranch, cfg.mediaRepoSsh, cfg.mediaRepoDir], { env: env(), stdio: 'pipe', timeout: 300000 });
  git(['sparse-checkout', 'set', '--cone', 'schedule', 'stats']);
  git(['checkout', cfg.mediaRepoBranch]);
  git(['config', 'user.name', cfg.gitUserName]);
  git(['config', 'user.email', cfg.gitUserEmail]);
  return true;
}

function pull() {
  if (!ensureClone()) return false;
  git(['fetch', '--depth', '1', 'origin', cfg.mediaRepoBranch]);
  git(['reset', '--hard', `origin/${cfg.mediaRepoBranch}`]);
  return true;
}

// Write files (relative to repo root) and push. Retries once on non-fast-forward.
function commitAndPush(files, message) {
  if (!cfg.gitPushStats || !ensureClone()) return false;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      pull();
      for (const [rel, content] of Object.entries(files)) {
        const abs = path.join(cfg.mediaRepoDir, rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, content);
        git(['add', rel]);
      }
      const status = git(['status', '--porcelain']);
      if (!status) return true;
      git(['commit', '-m', message]);
      git(['push', 'origin', `HEAD:${cfg.mediaRepoBranch}`]);
      return true;
    } catch (e) {
      log.warn('git push attempt failed:', e.stderr || e.message);
      if (attempt === 1) throw e;
    }
  }
}

const dir = () => cfg.mediaRepoDir;
module.exports = { pull, commitAndPush, ensureClone, dir };
