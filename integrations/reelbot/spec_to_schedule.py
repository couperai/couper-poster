#!/usr/bin/env python3
"""
reelbot -> Couper Poster schedule file.

Usage (from the reelbot folder, after make.py + thumb.py):
  python3 spec_to_schedule.py --date 2026-12-16 --repo /path/to/couper-dukaan-media \
      d03_r1@17:30 d03_r2@19:00 d03_r3@20:30

Reads specs/<id>.json (seo.ig, seo.yt_title, seo.yt_desc, topic) and topics.json (niche),
merges into <repo>/schedule/<date>.json (existing items with the same id are replaced).
Then commit + push the repo as usual. Couper Poster imports it within 5 minutes and the posts
wait for "Approve" in the dashboard (unless AUTO_APPROVE=true).
"""
import argparse, json, os, re, subprocess, sys

p = argparse.ArgumentParser()
p.add_argument('--date', required=True)
p.add_argument('--repo', required=True)
p.add_argument('--specs', default='specs')
p.add_argument('--topics', default='topics.json')
p.add_argument('--platforms', default='instagram,facebook,youtube')
p.add_argument('--yt-privacy', default='public')
p.add_argument('items', nargs='+', help='id@HH:MM')
a = p.parse_args()

topics = []
if os.path.exists(a.topics):
    topics = json.load(open(a.topics, encoding='utf-8'))

def duration(path):
    try:
        if not os.path.exists(path):
            return None
        out = subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], stderr=subprocess.DEVNULL)
        return round(float(out.strip()), 2)
    except Exception:
        return None

out_path = os.path.join(a.repo, 'schedule', f'{a.date}.json')
os.makedirs(os.path.dirname(out_path), exist_ok=True)
existing = []
if os.path.exists(out_path):
    raw = json.load(open(out_path, encoding='utf-8'))
    existing = raw if isinstance(raw, list) else raw.get('posts', [])

new = []
for it in a.items:
    if '@' not in it or not re.match(r'^\d{1,2}:\d{2}$', it.split('@')[1]):
        sys.exit(f'bad item {it!r}, use id@HH:MM')
    rid, tm = it.split('@')
    spec = json.load(open(os.path.join(a.specs, f'{rid}.json'), encoding='utf-8'))
    seo = spec.get('seo', {})
    t = spec.get('topic')
    # niche: topics.json row marked "used <id>", else "kirana-1" style topic prefix, else spec['niche']
    row = next((r for r in topics if len(r) > 4 and str(r[4]).strip() == f'used {rid}'), None)
    niche = row[0] if row else (t.split('-')[0] if isinstance(t, str) and '-' in t else spec.get('niche'))
    if row: t = row[2]
    video_rel = f'reels/{rid}.mp4'
    item = {
        'id': rid, 'time': tm, 'type': 'reel', 'platforms': a.platforms.split(','),
        'video': video_rel, 'cover': f'thumbs/{rid}_thumb.jpg',
        'niche': niche, 'topic': str(t) if t is not None else None,
        'caption': seo.get('ig', ''),
        'youtube': {k: v for k, v in {'title': seo.get('yt_title'), 'description': seo.get('yt_desc'), 'privacy': a.yt_privacy}.items() if v},
    }
    d = duration(os.path.join(a.repo, video_rel))
    if d: item['duration'] = d
    new.append(item)

ids = {n['id'] for n in new}
merged = [e for e in existing if e.get('id') not in ids] + new
merged.sort(key=lambda x: x.get('time', ''))
json.dump({'date': a.date, 'posts': merged}, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f'wrote {out_path}: {len(merged)} item(s)')
