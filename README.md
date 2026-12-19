# Couper Poster

**by [Couper Ai Technologies](https://github.com/couperai)** · ![license](https://img.shields.io/badge/license-MIT-c6ff3d) · ![made by](https://img.shields.io/badge/made%20by-Couper%20Ai%20Technologies-111)

**Free, open-source, self-hosted social media autopilot** for Instagram, Facebook, YouTube, LinkedIn,
Google Business Profile, Pinterest, Threads, Bluesky and Telegram (plus ready-to-post assist for Reddit and Quora).
Schedule Reels, Shorts, long videos, posts, carousels and stories from a GitHub folder or a web
dashboard, get deep stats (3-second skip rate, retention, hook score, best time and best topic),
manage comments with keyword auto-replies, and let AI agents drive it through a REST API and an MCP server.

Made by [Couper Ai Technologies](https://dukaan.couperai.in) · MIT licence · हिंदी: [README.hi.md](README.hi.md)

> No paid service needed. You use your own free Meta developer app and your own Google Cloud project.
> The tool itself has no post or upload limits; only the platforms' own limits apply.

## Features

| | |
|---|---|
| **Publish** | Instagram Reels / image post / carousel / story · Facebook Reels / video / photo / multi-photo / story · YouTube Shorts + long videos (title, description, tags, thumbnail, playlist, scheduled publish) |
| **More platforms** | LinkedIn (profile or company page) · Google Business Profile updates with a button + **review inbox** · Pinterest video/image Pins · Threads · Bluesky · Telegram channel · Reddit & Quora in *assist* mode (you get the ready text + one-tap link, because their rules don't allow auto-posting) |
| **Schedule** | `schedule/YYYY-MM-DD.json` in your GitHub media repo (pulled every 5 min) **or** the drag-and-drop dashboard calendar · "auto" picks a good time slot (Pro learns it from your stats) |
| **Autopilot** | posts from your schedule go live by themselves (`AUTO_APPROVE=true`, like Buffer/Windsor) · dry-run until you set `POSTING_ENABLED=true` · retries 3× with backoff, then alerts · optional approval mode |
| **Stats** | views, reach, **3-sec skip rate**, avg watch time, retention %, likes, comments, shares, saves, follows · YouTube avg view %, retention curve, thumbnail CTR · hook score + "where people drop off" · best hours / niches / topics · follower growth · CSV export |
| **Feedback loop** | daily `stats/YYYY-MM-DD.json` + `stats/latest.json` pushed to your repo, so you (or an AI) can improve the next videos |
| **Comments** | unified inbox · keyword auto-replies (e.g. `DUKAAN` → link) · auto-hide abusive comments |
| **Alerts & report** | morning report + failure alerts via email (any SMTP), Telegram bot, or a webhook (e.g. your own WhatsApp bot) |
| **For AI agents** | REST API (`/api/v1`, Bearer key) + MCP server (Streamable HTTP at `/mcp`, or stdio) |
| **Light** | Node.js 20 + Express + SQLite, ~100–150 MB RAM, one systemd service, Hindi + English UI |

## Community vs Pro {#pro}

This repository is **Couper Poster Community** – free and open source (MIT), everything above.
**Couper Poster Pro** is a private add-on by Couper Ai Technologies that plugs into the same install
(folder `pro/`) and adds:

- Advanced stats: hook score, drop-off second, best hour / niche / topic ranking, learned "auto" time slots
- Niche viral tracker (competitor accounts, hashtags, YouTube) + weekly "us vs them" comparison
- AI DM inbox (Instagram + Messenger) with knowledge base, human hand-off and lead capture → CRM
- AI comment replies and comment → DM funnel
- Strategy, trends and viral reel ideas; monthly report
- Hook A/B testing with Instagram trial reels (winner auto-published)
- Evergreen recycle of hit reels
- DM → Couper Ai Dukaan shop signup (shop link, QR code, owner panel and guide sent in the DM)

Interested in Pro for your business or agency? Contact Couper Ai Technologies via the GitHub profile.

## Quick start (Ubuntu/Debian VPS)

```bash
sudo git clone https://github.com/couperai/couper-poster.git /opt/couper-poster
cd /opt/couper-poster
sudo bash deploy/install.sh --domain poster.example.com --email you@example.com
sudo -u couperposter npm --prefix /opt/couper-poster run set-password
sudo -u couperposter npm --prefix /opt/couper-poster run meta-token    # Instagram + Facebook
sudo -u couperposter npm --prefix /opt/couper-poster run yt-auth       # YouTube
sudo systemctl start couper-poster
sudo -u couperposter npm --prefix /opt/couper-poster run check         # read-only connection test
```

`install.sh` is safe on servers that already run other apps: it uses its own user, folder, port (3200) and
systemd unit; if **Caddy** is already running it adds one site block (with a backup + `caddy validate`), otherwise it uses its own Nginx file; never changes your Node.js version, and rolls back its own Nginx file if `nginx -t` fails.

Set the DNS **A record** for your domain to the server IP before using `--email` (HTTPS via Let's Encrypt).

## Connecting the platforms (all free)

**Meta (Instagram + Facebook)** – Instagram must be a Business/Creator account linked to your Facebook Page.
1. developers.facebook.com → *Create app* → use case for managing Pages / Instagram content.
2. Add permissions: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `pages_manage_engagement`,
   `read_insights`, `instagram_basic`, `instagram_content_publish`, `instagram_manage_insights`, `instagram_manage_comments`
3. Graph API Explorer → select your app → *Generate access token* with those permissions → run `npm run meta-token`
   and paste it. The script swaps it for a non-expiring Page token and writes it into `.env` (nothing is printed).
4. For your **own** accounts, development mode is enough (you are the app admin). Every self-hoster creates their own app, so no App Review is needed.

**YouTube**
1. console.cloud.google.com → new project → enable **YouTube Data API v3** and **YouTube Analytics API**.
2. OAuth consent screen → External → add yourself as user → **Publish app ("In production")**
   (in "Testing" Google expires refresh tokens after 7 days).
3. Credentials → OAuth client ID → **Desktop app** → run `npm run yt-auth`.
4. New projects upload as **private** until the free YouTube API compliance audit is approved – submit the audit form early.

**More platforms** (each is optional – fill only what you use; details in `.env.example`)

| Platform | Setup | Free? / approval |
|---|---|---|
| LinkedIn | linkedin.com/developers app → *Share on LinkedIn* → redirect `<BASE_URL>/oauth/callback` → `npm run linkedin-auth` | free; company page + comments need *Community Management API* approval (`-- --org`) |
| Google Business Profile | request GBP API access in Google Cloud, enable the 3 My Business APIs → `npm run gbp-auth` | free; Google reviews the access request (~14 days) |
| Pinterest | business account + developers.pinterest.com app → redirect `<BASE_URL>/oauth/callback` → `npm run pinterest-auth` | free; pins are private until *Standard* access |
| Threads | add the Threads use case to your Meta app → `npm run threads-token` | free, token refreshed weekly |
| Bluesky | bsky.app → App passwords → `npm run set-key BLUESKY_HANDLE` and `BLUESKY_APP_PASSWORD` | free, no approval |
| Telegram channel | bot from @BotFather, make it channel admin → `npm run set-key TELEGRAM_CHANNEL_ID` | free |
| Reddit, Quora | nothing – assist mode is on by default (`ASSIST_PLATFORMS`) | – |

**GitHub media repo** – add the public key printed by `install.sh` as a *Deploy key with write access*,
then set `MEDIA_REPO_SSH` and `MEDIA_RAW_BASE` in `.env`. See [docs/SCHEDULE_FORMAT.md](docs/SCHEDULE_FORMAT.md).

## API

All endpoints need a dashboard session or `Authorization: Bearer cp_…` (create keys in *Settings*).

```
GET  /api/v1/health                 POST /api/v1/posts                 GET  /api/v1/posts?from&to&status
PATCH /api/v1/posts/:id             POST /api/v1/posts/:id/approve     POST /api/v1/posts/:id/cancel
POST /api/v1/posts/:id/publish-now  POST /api/v1/targets/:id/retry      GET  /api/v1/posts/:id/stats
GET  /api/v1/stats/overview         GET  /api/v1/stats/rankings?days=30 GET  /api/v1/stats/best-slots
GET  /api/v1/stats/export.csv       GET  /api/v1/comments?unreplied=1   POST /api/v1/comments/:id/reply
GET|POST|PUT|DELETE /api/v1/rules   GET /api/v1/features
   POST /api/v1/upload?ext=mp4 (raw body, no app-side size limit)
POST /api/v1/jobs/{sync,stats,push-stats,report}
```

Example:
```bash
curl -X POST https://poster.example.com/api/v1/posts -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"type":"reel","scheduled_at":"auto","video_url":"https://…/reel.mp4","caption":"Hello #reels",
       "options":{"youtube":{"title":"Hello #shorts","privacy":"public"}}}'
```

## MCP (for Claude, ChatGPT and other agents)

Streamable HTTP endpoint: `POST https://poster.example.com/mcp` with header `Authorization: Bearer cp_…`.
Local stdio: `node /opt/couper-poster/src/mcp/stdio.js`.

Tools: `health`, `list_posts`, `get_post`, `schedule_post`, `cancel_post`, `post_stats`, `stats_overview`,
`best_time_slots`, `list_comments`, `reply_comment`, `list_auto_reply_rules` (Pro adds more).
Posts created by agents still wait for human approval unless `AUTO_APPROVE=true`.

## Security notes
- Secrets live only in `/opt/couper-poster/.env` (chmod 600). Never commit it.
- Login password is stored as a bcrypt hash; sessions are HMAC-signed HttpOnly cookies; login is rate-limited.
- API keys are stored as SHA-256 hashes and shown once.
- The app listens on 127.0.0.1 only; Nginx is the only public entry.
- Uploaded files are served at random, unguessable `/media/…` URLs (platforms must fetch them) and deleted after 30 days.

## Contributing
Issues and PRs welcome. Please never include tokens, phone numbers or customer data in issues, logs or tests.

## Credits
Couper Poster is made by **Couper Ai Technologies**. If you use or fork it, please keep the
"Made by Couper Ai Technologies" credit in the dashboard and README (see [NOTICE](NOTICE)).

## License
MIT © 2026 Ankit Parihar, Couper Ai Technologies
