# Couper Poster (हिंदी / Hinglish)

**Free, open-source, apne server par chalne wala social media autopilot** – Instagram, Facebook aur YouTube ke liye.
Reels, Shorts, long video, post, carousel aur story ko GitHub folder ya dashboard se schedule karo. Saath mein
gehre stats milte hain: 3-second skip rate, retention, hook score, best time aur best topic. Comments ka ek inbox hai
jismein keyword auto-reply bhi hai, aur AI agents REST API + MCP server se ise chala sakte hain.

[Couper Ai Technologies](https://dukaan.couperai.in) ne banaya · MIT licence · English: [README.md](README.md)

> Koi paid service nahi lagti. Aapka apna free Meta developer app aur apna Google Cloud project chahiye.
> Tool ki taraf se post ya upload ki koi limit nahi hai – sirf platform ki apni limits lagti hain.

## Kya-kya karta hai
- **Post karna:** IG Reel/post/carousel/story · FB Reel/video/photo/story · YouTube Shorts + long video (title, description, tags, thumbnail, playlist, scheduled publish)
- **Aur platform:** LinkedIn · Google Business Profile (post + reviews ka jawab) · Pinterest · Threads · Bluesky · Telegram channel · Reddit aur Quora (assist: text + link aapko milta hai)
- **Schedule:** GitHub repo mein `schedule/YYYY-MM-DD.json` (har 5 min padhta hai) ya dashboard ka drag-drop calendar. "auto" chuno to best time khud lagta hai (Pro mein aapke purane stats se seekh kar).
- **Safety:**
  - Shuru mein dry-run rehta hai (`POSTING_ENABLED=false`), yaani kuch public nahi hota.
  - Har nayi post **Approve** ka wait karti hai (`AUTO_APPROVE=false`).
  - Fail hone par 3 baar retry hota hai, phir alert aata hai.
- **Stats:**
  - views, reach, **3-sec skip rate**, avg watch time, retention %, likes, comments, shares, saves, follows
  - YouTube ke liye avg view %, retention curve aur thumbnail CTR
  - hook score, "log kahan chhod rahe hain", best time/niche/topic, follower growth aur CSV export
- **Sudhaar loop:** roz `stats/YYYY-MM-DD.json` GitHub par push hota hai, taaki agli videos behtar ban sakein.
- **Autopilot:** schedule wali posts bina approval ke khud time par live hoti hain (`AUTO_APPROVE=true`). Dashboard sirf dekhne aur stats ke liye hai.
- **Comments:** saare comments ek inbox mein aate hain. Keyword auto-reply hota hai (jaise `DUKAAN` → link), aur gaali wale comments apne-aap hide ho jaate hain.
- **Report:** roz subah report aati hai, aur fail hone par alert. Ye email, Telegram ya webhook se jaata hai (webhook se apna WhatsApp bot bhi jod sakte ho).
- **AI agents ke liye:** REST API (`/api/v1`) + MCP server (`/mcp`).

## Community aur Pro

Ye repo **Couper Poster Community** hai – free aur open source (MIT), upar ke saare features.
**Couper Poster Pro** Couper Ai Technologies ka private add-on hai, jo isi install mein `pro/` folder se judta hai. Usme ye hai:
- Advance stats: hook score, log kis second par chhod rahe hain, best time/niche/topic ranking
- Niche ke viral reels ka tracker aur har hafte "hum vs wo" comparison
- AI DM inbox, lead capture aur CRM
- AI comment reply aur comment → DM funnel
- Strategy, trend aur viral reel ideas; monthly report
- Hook A/B test (Instagram trial reels), evergreen recycle
- DM se Couper Ai Dukaan signup (link, QR, panel aur guide DM mein)

## Install (Ubuntu/Debian VPS)

```bash
sudo git clone https://github.com/couperai/couper-poster.git /opt/couper-poster
cd /opt/couper-poster
sudo bash deploy/install.sh --domain poster.example.com --email aap@example.com
sudo -u couperposter npm --prefix /opt/couper-poster run set-password
sudo -u couperposter npm --prefix /opt/couper-poster run meta-token
sudo -u couperposter npm --prefix /opt/couper-poster run yt-auth
sudo systemctl start couper-poster
sudo -u couperposter npm --prefix /opt/couper-poster run check
```

Server par pehle se chal rahe apps ko `install.sh` nahi chhedta:
- apna user, apna folder, apna port (3200), apni systemd service aur apni Nginx file use karta hai;
- Node.js ka version nahi badalta;
- `nginx -t` fail ho to sirf apni file hata deta hai.

## Platform jodna (sab free)
- **Meta:**
  - Instagram Business/Creator account hona chahiye, aur FB Page se linked.
  - developers.facebook.com par app banao, permissions jodo, Graph API Explorer se token nikalo.
  - Phir `npm run meta-token` chalao. Script token ko seedha `.env` mein likhta hai, screen par kuch nahi dikhata.
- **YouTube:**
  - Google Cloud mein YouTube Data API v3 + YouTube Analytics API enable karo.
  - OAuth consent screen ko **"In production"** karo. "Testing" mein refresh token 7 din mein khatam ho jaata hai.
  - Desktop app OAuth client banao aur `npm run yt-auth` chalao.
  - Naye project ki uploads audit pass hone tak private rehti hain, isliye audit form jaldi bharo.
- **Naye platform (sab optional):**
  - **LinkedIn:** developer app → *Share on LinkedIn* → `npm run linkedin-auth`. Company page ke liye LinkedIn ki approval lagti hai.
  - **Google Business Profile:** Google Cloud mein GBP API access ka form (free, ~14 din) → `npm run gbp-auth`. Reviews Inbox mein aate hain.
  - **Pinterest:** business account + app → `npm run pinterest-auth`. Standard access milne tak pins private rehte hain.
  - **Threads:** Meta app mein Threads jodo → `npm run threads-token`.
  - **Bluesky / Telegram channel:** `npm run set-key ...` se key daalo.
  - **Reddit, Quora:** inke rules auto-post nahi karne dete. Time par aapko taiyaar text + ek-tap link aata hai, post aap karte ho.
- **GitHub:** `install.sh` jo public deploy key dikhata hai, use media repo mein *Deploy key (write)* ki tarah daalo.

Schedule file ka format: [docs/SCHEDULE_FORMAT.md](docs/SCHEDULE_FORMAT.md)

## Suraksha
- Tokens sirf `.env` mein rehte hain (chmod 600), GitHub par kabhi nahi.
- Password bcrypt hash mein rehta hai. API keys ka bhi sirf hash save hota hai.
- App sirf 127.0.0.1 par sunta hai; bahar se sirf Nginx ke through pahuncha ja sakta hai.

## Credits
Couper Poster **Couper Ai Technologies** ne banaya hai. Use ya fork karte waqt "Made by Couper Ai Technologies" credit rakhein (dekhein [NOTICE](NOTICE)).

## License
MIT © 2026 Ankit Parihar, Couper Ai Technologies
