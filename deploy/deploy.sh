#!/usr/bin/env bash
# Builds the committed code here and puts it on the server. Goes back to the
# previous release if the new one is not healthy.
#   SERVER=terra@1.2.3.4 SITE=https://example.com deploy/deploy.sh
# SSH options can be set in ~/.ssh/config, or in SSH_OPTS.
set -euo pipefail
# Settings can be kept in deploy/.env, which is not committed.
ENV="$(dirname "$0")/.env"; if [ -f "$ENV" ]; then set -a; . "$ENV"; set +a; fi
: "${SERVER:?}" "${SITE:?}"
SSH="ssh ${SSH_OPTS:-}"
cd "$(dirname "$0")/.."
ID="$(date -u +%Y%m%d%H%M%S)-$(git rev-parse --short HEAD)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# A clean copy, so nothing uncommitted and no local secrets can be published.
git archive HEAD | tar -x -C "$WORK"
cp -Rc node_modules "$WORK/node_modules" 2>/dev/null || (cd "$WORK" && npm ci --silent)

# Packages are installed on the server, because better-sqlite3 is compiled for it.
# They are kept per package-lock.json, and prepared while the app builds here.
LOCK="$(shasum -a 256 "$WORK/package-lock.json" | cut -c1-16)"
tar -C "$WORK" -c package.json package-lock.json | $SSH "$SERVER" "LOCK=$LOCK bash -c '
  set -euo pipefail
  M=/opt/terracharts/modules/\$LOCK
  mkdir -p \$M.new && tar -x -C \$M.new
  if [ ! -d \$M ]; then
    { command -v make && command -v g++ && command -v python3; } >/dev/null || { sudo apt-get -o DPkg::Lock::Timeout=300 update -qq; sudo DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=300 install -y -qq build-essential python3 >/dev/null; }
    (cd \$M.new && npm ci --omit=dev --no-audit --no-fund --loglevel=error) && mv \$M.new \$M
  else rm -rf \$M.new; fi'" &
PACKAGES=$!
(cd "$WORK" && env -u KINDE_CLIENT_SECRET KINDE_SITE_URL="$SITE" npm run build)
wait "$PACKAGES"

REL="/opt/terracharts/releases/$ID"
$SSH "$SERVER" "mkdir -p $REL"
# .next/node_modules holds links the build needs, so only the top folder is skipped.
rsync -az --exclude /node_modules --exclude /.next/cache --exclude /.next/dev -e "$SSH" "$WORK/" "$SERVER:$REL/"
$SSH "$SERVER" "REL=$REL LOCK=$LOCK HOST=${SITE#https://} bash -s" <<'REMOTE'
set -euo pipefail
cd "$REL"
chmod -R a+rX . # the service runs as another user
cp -al "/opt/terracharts/modules/$LOCK/node_modules" node_modules
ln -sfn /var/cache/terracharts .next/cache
sed "s/^HOST /$HOST /" deploy/Caddyfile | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo cp deploy/terracharts.service deploy/terracharts-backup.service deploy/terracharts-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
OLD="$(readlink /opt/terracharts/current || true)"
healthy() { for _ in $(seq 60); do curl -sf -o /dev/null http://127.0.0.1:3300/api/health && return 0; sleep 1; done; return 1; }
ln -sfn "$REL" /opt/terracharts/current
sudo systemctl enable -q terracharts terracharts-backup.timer
sudo systemctl restart terracharts terracharts-backup.timer
if ! healthy; then
  sudo journalctl -u terracharts -n 40 --no-pager
  if [ -n "$OLD" ]; then ln -sfn "$OLD" /opt/terracharts/current; sudo systemctl restart terracharts; fi
  echo "The new release is not healthy." >&2
  exit 1
fi
sudo systemctl reload caddy 2>/dev/null || true
ls -1d /opt/terracharts/releases/* | sort | head -n -3 | xargs -r rm -rf
ls -1dt /opt/terracharts/modules/* | tail -n +3 | xargs -r rm -rf
echo "Running $REL"
REMOTE
