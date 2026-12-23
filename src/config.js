'use strict';
// Central config. All secrets come ONLY from environment (.env on the server, chmod 600).
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
require('dotenv').config({ path: process.env.COUPER_POSTER_ENV || path.join(ROOT, '.env') });

const bool = (v, d = false) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(String(v)));
const int = (v, d) => (v === undefined || v === '' || isNaN(parseInt(v, 10)) ? d : parseInt(v, 10));
const list = (v, d = []) => (v ? String(v).split(',').map(s => s.trim()).filter(Boolean) : d);

const cfg = {
  ROOT,
  port: int(process.env.PORT, 3200),
  host: process.env.HOST || '127.0.0.1', // behind Nginx; never expose directly
  baseUrl: process.env.BASE_URL || 'http://localhost:3200',
  tz: process.env.TZ || 'Asia/Kolkata',
  dataDir: process.env.DATA_DIR || path.join(ROOT, 'data'),

  // Safety switches
  postingEnabled: bool(process.env.POSTING_ENABLED, false), // false = dry-run (nothing goes public)
  autoApprove: bool(process.env.AUTO_APPROVE, true),         // false = every imported post waits for approval in dashboard
  agentCanPublish: bool(process.env.AGENT_CAN_PUBLISH, false), // false = API/MCP agents can schedule, but only a human can approve/publish/reply

  // Dashboard login
  adminUser: process.env.ADMIN_USER || 'admin',
  adminPasswordHash: process.env.ADMIN_PASSWORD_HASH || '',
  sessionSecret: process.env.SESSION_SECRET || '',
  cookieSecure: bool(process.env.COOKIE_SECURE, true),

  // Meta (Instagram + Facebook)
  graphVersion: process.env.META_GRAPH_VERSION || 'v26.0',
  metaAppId: process.env.META_APP_ID || '',
  metaAppSecret: process.env.META_APP_SECRET || '',
  fbPageId: process.env.FB_PAGE_ID || '',
  fbPageToken: process.env.FB_PAGE_TOKEN || '',
  igUserId: process.env.IG_USER_ID || '',
  igToken: process.env.IG_ACCESS_TOKEN || '', // optional; defaults to page token (Instagram API with Facebook Login)

  // YouTube
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  ytRefreshToken: process.env.YT_REFRESH_TOKEN || '',
  ytChannelId: process.env.YT_CHANNEL_ID || '',      // optional: uploads for the .env account stop if the token is another channel
  ytDefaultPrivacy: process.env.YT_DEFAULT_PRIVACY || 'private', // private | unlisted | public
  ytCategoryId: process.env.YT_CATEGORY_ID || '22',
  // YouTube video + title language (BCP-47, e.g. hi, en-US). A workspace can have its own (Pro: Workspaces → YouTube settings).
  ytLanguage: process.env.YT_LANGUAGE || 'hi',
  ytAudioLanguage: process.env.YT_AUDIO_LANGUAGE || '',     // empty = same as ytLanguage
  // YouTube "altered or synthetic content" (AI) label: true / false; empty = not sent (YouTube's own default)
  ytSynthetic: /^(1|true|yes|on)$/i.test(process.env.YT_SYNTHETIC || '') ? true : /^(0|false|no|off)$/i.test(process.env.YT_SYNTHETIC || '') ? false : null,
  ytDailyUploadLimit: int(process.env.YT_DAILY_UPLOAD_LIMIT, 100),

  // LinkedIn (personal profile with w_member_social; company page needs LinkedIn Community Management API approval)
  linkedinClientId: process.env.LINKEDIN_CLIENT_ID || '',
  linkedinClientSecret: process.env.LINKEDIN_CLIENT_SECRET || '',
  linkedinToken: process.env.LINKEDIN_ACCESS_TOKEN || '',
  linkedinTokenExpires: int(process.env.LINKEDIN_TOKEN_EXPIRES, 0),   // unix ms
  linkedinAuthor: process.env.LINKEDIN_AUTHOR_URN || '',              // urn:li:person:xxx or urn:li:organization:123
  linkedinVersion: process.env.LINKEDIN_VERSION || '202610',

  // Google Business Profile (needs GBP API access approval from Google; uses the same Google OAuth client)
  gbpRefreshToken: process.env.GBP_REFRESH_TOKEN || '',
  gbpAccountId: process.env.GBP_ACCOUNT_ID || '',
  gbpLocationId: process.env.GBP_LOCATION_ID || '',
  gbpLanguage: process.env.GBP_LANGUAGE || 'hi',
  gbpDefaultCtaUrl: process.env.GBP_DEFAULT_CTA_URL || '',

  // Pinterest (API v5; public pins need Standard access)
  pinterestClientId: process.env.PINTEREST_CLIENT_ID || '',
  pinterestClientSecret: process.env.PINTEREST_CLIENT_SECRET || '',
  pinterestRefreshToken: process.env.PINTEREST_REFRESH_TOKEN || '',
  pinterestBoardId: process.env.PINTEREST_BOARD_ID || '',
  pinterestLink: process.env.PINTEREST_DEFAULT_LINK || '',

  // Threads (Meta)
  threadsUserId: process.env.THREADS_USER_ID || '',
  threadsToken: process.env.THREADS_ACCESS_TOKEN || '',

  // Bluesky (app password from bsky.app → Settings → App passwords)
  blueskyHandle: process.env.BLUESKY_HANDLE || '',
  blueskyAppPassword: process.env.BLUESKY_APP_PASSWORD || '',
  blueskyService: process.env.BLUESKY_SERVICE || 'https://bsky.social',

  // Telegram channel (bot must be admin of the channel)
  telegramChannelBotToken: process.env.TELEGRAM_CHANNEL_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || '',
  telegramChannelId: process.env.TELEGRAM_CHANNEL_ID || '',

  // Reddit + Quora: no automated posting allowed by their rules/APIs → "assist" mode (ready text + link sent to you)
  redditSubreddit: process.env.REDDIT_DEFAULT_SUBREDDIT || '',
  assistPlatforms: list(process.env.ASSIST_PLATFORMS, ['reddit', 'quora']),

  // Media repo (GitHub)
  mediaRepoSsh: process.env.MEDIA_REPO_SSH || '',           // git@github.com:couperai/couper-dukaan-media.git
  mediaRepoDir: process.env.MEDIA_REPO_DIR || '',
  mediaRepoBranch: process.env.MEDIA_REPO_BRANCH || 'main',
  mediaRawBase: process.env.MEDIA_RAW_BASE || '',           // https://raw.githubusercontent.com/couperai/couper-dukaan-media/main
  gitSshKey: process.env.GIT_SSH_KEY_PATH || '',            // deploy key with write access (for stats push)
  gitPushStats: bool(process.env.GIT_PUSH_STATS, true),
  gitUserName: process.env.GIT_USER_NAME || 'Couper Poster Bot',
  gitUserEmail: process.env.GIT_USER_EMAIL || 'poster-bot@users.noreply.github.com',

  // Jobs
  tickMinutes: int(process.env.TICK_MINUTES, 5),
  statsEveryHours: int(process.env.STATS_EVERY_HOURS, 6),
  inboxEveryMinutes: int(process.env.INBOX_EVERY_MINUTES, 15),
  reportHour: int(process.env.REPORT_HOUR, 9),
  maxAttempts: int(process.env.MAX_ATTEMPTS, 3),
  retryMinutes: list(process.env.RETRY_MINUTES, ['2', '10', '30']).map(Number),

  // Alerts (all optional, all free)
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: int(process.env.SMTP_PORT, 465),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.ALERT_EMAIL_FROM || process.env.SMTP_USER || '',
  },
  alertEmailTo: process.env.ALERT_EMAIL_TO || '',
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || '',
  telegramChatId: process.env.TELEGRAM_CHAT_ID || '',
  alertWebhookUrl: process.env.ALERT_WEBHOOK_URL || '',     // e.g. your own CRM/WhatsApp bot endpoint
  alertWebhookToken: process.env.ALERT_WEBHOOK_TOKEN || '',

  // Engagement (Community: keyword replies + hiding abusive comments)
  autoReplyEnabled: bool(process.env.AUTO_REPLY_ENABLED, true),
  hideAbusive: bool(process.env.HIDE_ABUSIVE_COMMENTS, true),

  // Optional Pro add-on folder (loaded only if it contains index.js)
  proDir: process.env.PRO_DIR || '',

  // MCP
  mcpHttpEnabled: bool(process.env.MCP_HTTP_ENABLED, true),
};

cfg.proDir = cfg.proDir || path.join(ROOT, 'pro');
cfg.mediaRepoDir = cfg.mediaRepoDir || path.join(cfg.dataDir, 'media-repo');
cfg.dbPath = path.join(cfg.dataDir, 'poster.db');
fs.mkdirSync(cfg.dataDir, { recursive: true });
process.env.TZ = cfg.tz;

// which platforms are configured, for the default account or for one account's overrides (see accounts below)
const hasFor = c => ({
  instagram: !!(c.igUserId && (c.igToken || c.fbPageToken)),
  facebook: !!(c.fbPageId && c.fbPageToken),
  youtube: !!(c.googleClientId && c.googleClientSecret && c.ytRefreshToken),
  linkedin: !!(c.linkedinToken && c.linkedinAuthor),
  gbp: !!(c.googleClientId && c.googleClientSecret && c.gbpRefreshToken && c.gbpAccountId && c.gbpLocationId),
  pinterest: !!(c.pinterestClientId && c.pinterestClientSecret && c.pinterestRefreshToken && c.pinterestBoardId),
  threads: !!(c.threadsUserId && c.threadsToken),
  bluesky: !!(c.blueskyHandle && c.blueskyAppPassword),
  telegram: !!(c.telegramChannelBotToken && c.telegramChannelId),
  reddit: c.assistPlatforms.includes('reddit'),
  quora: c.assistPlatforms.includes('quora'),
  repo: !!c.mediaRepoSsh,
});
cfg.has = hasFor(cfg);

/*
 * Multiple accounts: a post can belong to an account (posts.account). While it is published, the Pro add-on's
 * accountCreds hook returns that account's tokens (fbPageToken, igUserId, ytRefreshToken, …) and they are
 * overlaid on this config for that call only (AsyncLocalStorage), so every platform module reads the right
 * account without any change. Outside such a call the .env account is used, exactly as before.
 */
const { AsyncLocalStorage } = require('async_hooks');
const als = new AsyncLocalStorage();
const proxy = new Proxy(cfg, {
  get(t, k) {
    const o = als.getStore();
    if (!o) return t[k];
    if (k === 'has') return o.__has || (o.__has = hasFor(new Proxy(t, { get: (tt, kk) => (kk in o ? o[kk] : tt[kk]) })));
    return Object.prototype.hasOwnProperty.call(o, k) ? o[k] : t[k];
  },
});
cfg.withAccount = (overrides, fn) => als.run({ ...overrides }, fn);
cfg.currentAccount = () => { const o = als.getStore(); return o ? o.__account || null : null; };

module.exports = proxy;

