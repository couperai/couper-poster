#!/usr/bin/env bash
# Couper Poster – one-command install (Ubuntu/Debian, run as root from inside the cloned repo).
#   sudo bash deploy/install.sh --domain poster.example.com [--email you@example.com] [--port 3200] [--proxy auto|caddy|nginx|none]
# Web server: if Caddy is already running it is used (HTTPS automatic); otherwise Nginx + Let's Encrypt.
# Safe for servers that already host other apps: own user, own folder, own port, own systemd unit,
# own Nginx file. It never changes your Node.js version or any other site's config.
set -euo pipefail

DOMAIN=""; EMAIL=""; PROXY="auto"; NODE_BIN=""; PORT=3200; APP_DIR="/opt/couper-poster"; APP_USER="couperposter"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2;;
    --email)  EMAIL="$2"; shift 2;;
    --port)   PORT="$2"; shift 2;;
    --proxy)  PROXY="$2"; shift 2;;   # auto | caddy | nginx | none
    --node)   NODE_BIN="$2"; shift 2;;  # absolute path of a system-wide node (e.g. /usr/bin/node)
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
if [[ -z "$NODE_BIN" ]]; then
  # prefer a system-wide node over whatever is first in root's PATH (nvm, bundled agents…)
  for c in /usr/bin/node /usr/local/bin/node "$(command -v node 2>/dev/null)"; do [[ -n "$c" && -x "$c" ]] && { NODE_BIN="$c"; break; }; done
fi
[[ -n "$NODE_BIN" && -x "$NODE_BIN" ]] || die "Node.js not found. Install Node 20+ first (https://nodejs.org)."
NODE_MAJOR=$("$NODE_BIN" -p 'process.versions.node.split(".")[0]')
[[ "$NODE_MAJOR" -ge 20 ]] || die "Node $NODE_MAJOR found, need 20+. Upgrade manually (check other apps on this server first)."
NODE_BIN="$(readlink -f "$NODE_BIN")"
NODE_DIR="$(dirname "$NODE_BIN")"; export PATH="$NODE_DIR:$PATH"   # npm below uses this same node
echo "  using $NODE_BIN (v$("$NODE_BIN" -v | tr -d v))"
case "$NODE_BIN" in /root/*|/home/*) die "node is at $NODE_BIN (inside a home folder). The service user cannot use it. Install a system-wide Node 20+ (e.g. /usr/bin/node) or pass --node /path/to/node";; esac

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
    # get the certificate only, then write our own HTTPS file (more reliable on servers with many sites / wildcards)
    if certbot certonly --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --keep-until-expiring; then
      bash "$APP_DIR/deploy/nginx-ssl.sh" "$DOMAIN" "$PORT"
    else
      echo "certbot failed – check the DNS A record for $DOMAIN, then run: certbot certonly --nginx -d $DOMAIN && bash $APP_DIR/deploy/nginx-ssl.sh $DOMAIN $PORT"
    fi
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
