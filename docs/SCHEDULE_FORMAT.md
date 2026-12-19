# Schedule format – `schedule/YYYY-MM-DD.json`

Couper Poster pulls your media repo every 5 minutes (`TICK_MINUTES`) and reads every
`schedule/YYYY-MM-DD.json` from yesterday onwards. Times are in `TZ` (default `Asia/Kolkata`).

Items whose time is more than 1 hour in the past when first seen are ignored (no surprise old posts).
Editing a file updates posts that are not published yet (matched by `id`). Removing an item does **not** delete it –
cancel it in the dashboard.

## Simple form (array) – the reelbot "queue" format works as-is

```json
[
  {
    "id": "d01_r3",
    "time": "17:30",
    "video": "reels/d01_r3.mp4",
    "cover": "thumbs/d01_r3_thumb.jpg",
    "caption": "Instagram/Facebook caption with #hashtags"
  }
]
```

Relative paths are joined to `MEDIA_RAW_BASE`. Full `https://` URLs also work.

## Full form

```json
{
  "date": "2026-12-16",
  "posts": [
    {
      "id": "d03_r1",
      "time": "19:00",
      "type": "reel",
      "platforms": ["instagram", "facebook", "youtube"],
      "video": "reels/d03_r1.mp4",
      "cover": "thumbs/d03_r1_thumb.jpg",
      "duration": 28.4,
      "niche": "kirana",
      "topic": "4",
      "caption": "default caption (IG + FB)",
      "instagram": { "caption": "IG-only caption", "share_to_feed": true, "thumb_offset_ms": 1500 },
      "facebook":  { "caption": "FB-only caption" },
      "youtube": {
        "title": "Title ≤ 100 chars #shorts",
        "description": "YouTube description with links",
        "tags": ["online dukaan", "kirana"],
        "privacy": "public",
        "publish_at": "19:00",
        "playlist_id": "PLxxxx",
        "set_thumbnail": false
      }
    },
    {
      "id": "w01_long",
      "time": "18:00",
      "type": "long",
      "platforms": ["youtube", "facebook"],
      "video": "long/w01_long.mp4",
      "cover": "thumbs/w01_long.jpg",
      "youtube": { "title": "…", "description": "…\n\n00:00 Intro\n01:10 …", "tags": ["…"] }
    },
    { "id": "s01", "time": "10:00", "type": "story", "platforms": ["instagram", "facebook"], "images": ["stories/s01.jpg"] },
    { "id": "c01", "time": "13:00", "type": "carousel", "platforms": ["instagram", "facebook"], "images": ["slides/c01_1.jpg", "slides/c01_2.jpg"], "caption": "…" }
  ]
}
```

Shortcuts also accepted: `yt_title`, `yt_desc`, `yt_tags` (same as reelbot `seo`), `ig` as a string caption,
`at` (full ISO time instead of `date` + `time`), `skip: true` to ignore an item.

| type | Instagram | Facebook | YouTube |
|---|---|---|---|
| `reel` / `short` | Reel | Reel | Short |
| `long` | Reel (IG has no long-video API) | Page video | Video (custom thumbnail) |
| `post` | Image post | Photo post | – |
| `carousel` | Carousel (2–10) | Multi-photo post | – |
| `story` | Story | Story | – |

Platform limits still apply (e.g. Instagram's 24-hour API publishing limit, YouTube upload quota, file size
limits of where you host media).

## More platforms (v0.5)

Add any of these to `platforms`: `linkedin`, `gbp` (Google Business Profile), `pinterest`, `threads`, `bluesky`,
`telegram`, `reddit`, `quora`. Each takes an optional override – a plain string is used as that platform's caption:

```json
{
  "id": "d05_r2", "time": "18:30", "type": "reel",
  "platforms": ["instagram", "facebook", "youtube", "linkedin", "gbp", "pinterest", "threads", "telegram", "reddit"],
  "video": "reels/d05_r2.mp4", "cover": "thumbs/d05_r2.jpg",
  "caption": "Main caption #hashtags",
  "linkedin":  "Professional version of the caption for LinkedIn",
  "gbp":       { "caption": "Short shop update (hashtags removed automatically)", "cta_url": "https://dukaan.couperai.in", "cta_type": "LEARN_MORE" },
  "pinterest": { "title": "Pin title ≤ 100", "link": "https://dukaan.couperai.in", "board_id": "optional" },
  "threads":   "Short Threads text ≤ 500",
  "bluesky":   "≤ 300 chars",
  "telegram":  "Channel caption",
  "reddit":    { "subreddit": "IndiaBusiness", "title": "Question-style title", "link": "https://..." },
  "quora":     { "question_url": "https://www.quora.com/...", "answer": "Full answer text" }
}
```

| Platform | What gets posted | Notes |
|---|---|---|
| LinkedIn | text + video or image | personal profile self-serve; company page needs LinkedIn approval |
| Google Business | photo update + button (video link) | GBP API access approval from Google; reviews come into Inbox |
| Pinterest | video Pin or image Pin on a board | public only after Standard access |
| Threads | text / image / video | replies come into Inbox |
| Bluesky | text + image (≤ ~950 KB) or link card | free, app password |
| Telegram | video / photo / album / text in your channel | bot must be channel admin |
| Reddit, Quora | **assist** – you get the ready text + one-tap link | their rules don't allow auto-posting |

`"type": "text"` makes a text-only post (LinkedIn, Threads, Bluesky, Telegram, Facebook, Google Business, Reddit, Quora).
