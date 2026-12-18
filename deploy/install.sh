#!/usr/bin/env bash
# Couper Poster – one-command install (Ubuntu/Debian, run as root from inside the cloned repo).
#   sudo bash deploy/install.sh --domain poster.example.com [--email you@example.com] [--port 3200] [--proxy auto|caddy|nginx|none]
# Web server: if Caddy is already running it is used (HTTPS automatic); otherwise Nginx + Let's Encrypt.
# Safe for servers that already host other apps: own user, own folder, own port, own systemd unit,
# own Nginx file. It never changes your Node.js version or any other site's config.
set -euo pipefail

DOMAIN=""; EMAIL=""; PROXY="auto"; PORT=3200; APP_DIR="/opt/couper-poster"; APP_USER="couperposter"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2;;
    --email)  EMAIL="$2"; shift 2;;
    --port)   PORT="$2"; shift 2;;
    --proxy)  PROXY="$2"; shift 2;;   # auto | caddy | nginx | none
    *) echo "unknown option $1"; exit 1;;
  esac
done

say(){ printf "\n\033[1;32m==> %s\033[0m\n" "$*"; }
die(){ printf "\n\033[1;31mERROR: %s\033[0m\n" "$*"; exit 1; }

[[ $EUID -eq 0 ]] || die "run with sudo"
SRC_DIR="$(cd "$(dirname "$0")/.." && pwd)"
[[ "$SRC_DIR" == "$APP_DIR" ]] || die "clone the repo into $APP_DIR first (git clone ... $APP_DIR), then run this script from there"
[[ -n "$DOMAIN" ]] || die "--domain is required"

say "Checking Node.js (needs 20+; existing install is NOT changed)"
command -v node >/dev/null || die "Node.js not found. Install Node 20+ first (https://nodejs.org)."
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[[ "$NODE_MAJOR" -ge 20 ]] || die "Node $NODE_MAJOR found, need 20+. Upgrade manually (check other apps on this server first)."
NODE_BIN="$(readlink -f "$(command -v node)")"
case "$NODE_BIN" in /root/*|/home/*) die "node is at $NODE_BIN (inside a home folder, e.g. nvm). The service user cannot use it safely. Install a system-wide Node 20+ (e.g. /usr/bin/node) or tell me the path.";; esac

say "Checking port $PORT is free"
if ss -ltn "( sport = :$PORT )" | grep -q ":$PORT"; then
  if ! systemctl is-active --quiet couper-poster; then die "port $PORT already in use by another program"; fi
fi

if [[ "$PROXY" == "auto" ]]; then
  if systemctl is-active --quiet caddy; then PROXY=caddy
  elif systemctl is-active --quiet nginx || ! ss -ltn '( sport = :80 )' | grep -q ':80'; then PROXY=nginx
  else die "port 80 is used by something other than Caddy/Nginx – re-run with --proxy none and set up your proxy by hand"; fi
fi
say "Web server: $PROXY"

say "Installing small system packages if missing (git, ffmpeg for ffprobe$( [[ $PROXY == nginx ]] && echo ', nginx, certbot'))"
NEED=()
command -v git >/dev/null || NEED+=(git)
command -v ffprobe >/dev/null || NEED+=(ffmpeg)
if [[ "$PROXY" == "nginx" ]]; then
  command -v nginx >/dev/null || NEED+=(nginx)
  command -v certbot >/dev/null || NEED+=(certbot python3-certbot-nginx)
fi
command -v make >/dev/null || NEED+=(build-essential)
if [[ ${#NEED[@]} -gt 0 ]]; then apt-get update -y && apt-get install -y "${NEED[@]}"; fi

say "Creating service user $APP_USER"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"

say "Installing npm dependencies"
cd "$APP_DIR"
if [[ -f package-lock.json ]]; then npm ci --omit=dev --no-audit --no-fund; else npm install --omit=dev --no-audit --no-fund; fi

say "Preparing .env (chmod 600)"
if [[ ! -f .env ]]; then
  cp .env.example .env
  SECRET=$(node -e 'console.log(require("crypto").randomBytes(48).toString("base64url"))')
  sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=$SECRET|" .env
  sed -i "s|^BASE_URL=.*|BASE_URL=https://$DOMAIN|" .env
  sed -i "s|^PORT=.*|PORT=$PORT|" .env
fi
mkdir -p data .ssh
if [[ ! -f .ssh/media_deploy_key ]]; then
  ssh-keygen -t ed25519 -N "" -C "couper-poster@$DOMAIN" -f .ssh/media_deploy_key >/dev/null
fi
chown -R "$APP_USER:$APP_USER" "$APP_DIR"
chmod 600 .env .ssh/media_deploy_key
chmod 700 .ssh data

say "Installing systemd service couper-poster"
sed "s|/opt/couper-poster|$APP_DIR|g; s|User=couperposter|User=$APP_USER|; s|Group=couperposter|Group=$APP_USER|; s|__NODE__|$NODE_BIN|" deploy/couper-poster.service > /etc/systemd/system/couper-poster.service
systemctl daemon-reload
systemctl enable couper-poster >/dev/null

if [[ "$PROXY" == "caddy" ]]; then
  say "Caddy site for $DOMAIN (HTTPS is automatic)"
  CF=/etc/caddy/Caddyfile
  if grep -q "^$DOMAIN {" "$CF"; then echo "  $DOMAIN already in $CF – left unchanged"
  else
    BK="$CF.bak-couper-poster-$(date +%F-%H%M%S)"; cp "$CF" "$BK"
    printf '\n# Couper Poster (added by install.sh)\n%s {\n\tencode gzip\n\trequest_body {\n\t\tmax_size 4GB\n\t}\n\treverse_proxy 127.0.0.1:%s\n}\n' "$DOMAIN" "$PORT" >> "$CF"
    if ! caddy validate --config "$CF" --adapter caddyfile >/dev/null 2>&1; then
      cp "$BK" "$CF"; die "caddy validate failed – Caddyfile restored from $BK, nothing else changed"
    fi
    systemctl reload caddy || { cp "$BK" "$CF"; systemctl reload caddy; die "caddy reload failed – Caddyfile restored"; }
    echo "  added $DOMAIN to $CF (backup: $BK)"
  fi
elif [[ "$PROXY" == "nginx" ]]; then
say "Nginx site for $DOMAIN (separate file)"
  if [[ -d /etc/nginx/sites-enabled ]]; then SITE=/etc/nginx/sites-available/couper-poster-$DOMAIN.conf; LINK=/etc/nginx/sites-enabled/couper-poster-$DOMAIN.conf
  else SITE=/etc/nginx/conf.d/couper-poster-$DOMAIN.conf; LINK=""; fi
  NEW_SITE=0
  if [[ ! -f "$SITE" ]]; then
    sed "s|__DOMAIN__|$DOMAIN|g; s|__PORT__|$PORT|g" deploy/nginx-site.conf > "$SITE"
    [[ -n "$LINK" ]] && ln -sf "$SITE" "$LINK"
    NEW_SITE=1
  else
    echo "  $SITE already exists – left unchanged"
  fi
  if ! nginx -t; then
    # roll back only our own file so other sites keep working
    if [[ $NEW_SITE -eq 1 ]]; then rm -f "$SITE"; [[ -n "$LINK" ]] && rm -f "$LINK"; fi
    die "nginx config test failed – our file was removed, nothing else was changed"
  fi
  systemctl reload nginx
  
  if [[ -n "$EMAIL" ]]; then
    say "HTTPS certificate (Let's Encrypt) for $DOMAIN only"
    certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --redirect || echo "certbot failed – check DNS A record for $DOMAIN, then re-run: certbot --nginx -d $DOMAIN"
  fi
else
  say "No web server set up (--proxy none). Point your proxy at http://127.0.0.1:$PORT"
fi

echo
echo "------------------------------------------------------------------"
echo " Installed. Service is enabled but NOT started yet."
echo " Next:"
echo "  1) sudo -u $APP_USER npm --prefix $APP_DIR run set-password"
echo "  2) Add this PUBLIC deploy key to your media repo (Settings → Deploy keys, allow write):"
echo "     $(cat .ssh/media_deploy_key.pub)"
echo "  3) Fill tokens: sudo -u $APP_USER npm --prefix $APP_DIR run meta-token / yt-auth"
echo "  4) sudo systemctl start couper-poster && sudo journalctl -u couper-poster -f"
echo " POSTING_ENABLED=false (dry-run) until you change it in $APP_DIR/.env"
echo "------------------------------------------------------------------"
