# Security

## Reporting a vulnerability
Please do **not** open a public issue. Email the maintainer (see the GitHub profile of the repository owner) or use
GitHub's *Report a vulnerability* button on the Security tab. We aim to reply within 7 days.

## Security model (v0.2.x)
- **Secrets** live only in `.env` on the server (chmod 600, owned by the service user). Nothing secret is logged:
  access tokens are scrubbed from log lines and API error messages.
- **Dashboard login**: bcrypt password hash, HMAC-signed HttpOnly + Secure + SameSite=Strict cookie, 7-day expiry,
  all sessions invalidated when the password changes, login rate limit (8 tries / 15 min / IP).
  State-changing requests from the browser also need an `X-Requested-With` header (CSRF defence in depth).
- **API keys** are random 192-bit `cp_…` strings stored as SHA-256 hashes, shown once, revocable.
- **Human-in-the-loop**: API/MCP agents can create drafts, read stats and add watch sources, but cannot approve,
  publish now or reply to comments unless `AGENT_CAN_PUBLISH=true`. New posts wait for approval unless `AUTO_APPROVE=true`.
  Default is dry-run (`POSTING_ENABLED=false`).
- **SSRF protection**: media URLs must be `http(s)`, without credentials, and must not resolve to private, loopback,
  link-local or metadata addresses (checked on every redirect hop). `ffprobe` runs with a protocol whitelist
  (`https,http,tls,tcp`) and no shell.
- **Public stats push**: the daily JSON never includes captions, tokens or YouTube videos that are not public yet.
  Competitor analysis is not pushed unless `GIT_PUSH_COMPETITORS=true`.
- **HTTP hardening**: app binds to 127.0.0.1 behind Nginx; CSP, X-Frame-Options DENY, nosniff, Referrer-Policy,
  Permissions-Policy, HSTS on HTTPS. Dashboard escapes all dynamic text and only renders http(s) links.
- **CSV export** neutralises spreadsheet formulas (`= + - @`).
- **systemd sandbox**: dedicated user, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `PrivateDevices`,
  `NoNewPrivileges`, writes only inside its own folder.
- **Competitor data** uses only official APIs (Instagram Business Discovery / Hashtag, YouTube Data API). No scraping.

- **Webhooks (Pro)**: Meta webhook POSTs are rejected unless the `X-Hub-Signature-256` HMAC (app secret) matches; the
  verify token is random and lives only in `.env`.
- **DM bot (Pro)**: answers only from your knowledge base, cannot take actions (no refunds, no orders); a customer can try
  to talk it into saying something odd, so keep prices/policies in the knowledge base exact.
- **Leads (Pro)** (names + phone numbers) stay in your own SQLite database and go only to the webhook you configure.

## Known limits
- Uploaded media are served at unguessable public URLs (platforms must download them) and deleted after 30 days.
- DNS re-binding between the SSRF check and the actual download is theoretically possible; the service user has no
  access to other apps' files and the server's other services should still require their own auth.
- Upload size is not limited by the app (only by your disk); uploads require login.
