#!/usr/bin/env bash
# Couper Poster: write the HTTPS Nginx config for DOMAIN using an existing Let's Encrypt certificate.
#   sudo bash deploy/nginx-ssl.sh poster.example.com [port]
# Only touches Couper Poster's own Nginx file; keeps a backup and restores it if `nginx -t` fails.
set -euo pipefail
DOMAIN="${1:?usage: nginx-ssl.sh <domain> [port]}"; PORT="${2:-3200}"
[[ $EUID -eq 0 ]] || { echo "run with sudo"; exit 1; }
CERT=/etc/letsencrypt/live/$DOMAIN
[[ -f $CERT/fullchain.pem && -f $CERT/privkey.pem ]] || { echo "No certificate at $CERT. Get one first: certbot certonly --nginx -d $DOMAIN"; exit 1; }
if [[ -d /etc/nginx/sites-enabled ]]; then SITE=/etc/nginx/sites-available/couper-poster-$DOMAIN.conf; LINK=/etc/nginx/sites-enabled/couper-poster-$DOMAIN.conf
else SITE=/etc/nginx/conf.d/couper-poster-$DOMAIN.conf; LINK=""; fi
DIR="$(cd "$(dirname "$0")" && pwd)"
BK=""
if [[ -f $SITE ]]; then BK="/root/couper-poster-nginx-$DOMAIN.bak-$(date +%F-%H%M%S)"; cp "$SITE" "$BK"; echo "backup: $BK"; fi
sed "s|__DOMAIN__|$DOMAIN|g; s|__PORT__|$PORT|g" "$DIR/nginx-site-ssl.conf" > "$SITE"
[[ -n $LINK ]] && ln -sf "$SITE" "$LINK"
if nginx -t; then
  systemctl reload nginx
  echo "✓ HTTPS config active for $DOMAIN → 127.0.0.1:$PORT"
else
  if [[ -n $BK ]]; then cp "$BK" "$SITE"; else rm -f "$SITE"; [[ -n $LINK ]] && rm -f "$LINK"; fi
  nginx -t && systemctl reload nginx
  echo "✗ nginx -t failed – our file was restored, nothing else changed"; exit 1
fi
