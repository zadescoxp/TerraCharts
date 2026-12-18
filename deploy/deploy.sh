#!/usr/bin/env bash
# Builds the committed code here and puts it on the server. Goes back to the
# previous release if the new one is not healthy.
#   SERVER=terra@1.2.3.4 SITE=https://example.com deploy/deploy.sh
# SSH options can be set in ~/.ssh/config, or in SSH_OPTS.
set -euo pipefail
: "${SERVER:?}" "${SITE:?}"
SSH="ssh ${SSH_OPTS:-}"
cd "$(dirname "$0")/.."
ID="$(date -u +%Y%m%d%H%M%S)-$(git rev-parse --short HEAD)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# A clean copy, so nothing uncommitted and no local secrets can be published.
git archive HEAD | tar -x -C "$WORK"
cp -Rc node_modules "$WORK/node_modules" 2>/dev/null || (cd "$WORK" && npm ci --silent)
(cd "$WORK" && env -u KINDE_CLIENT_SECRET KINDE_SITE_URL="$SITE" npm run build)

REL="/opt/terracharts/releases/$ID"
$SSH "$SERVER" "mkdir -p $REL"
rsync -az --exclude node_modules --exclude .next/cache --exclude .next/dev -e "$SSH" "$WORK/" "$SERVER:$REL/"
$SSH "$SERVER" "REL=$REL HOST=${SITE#https://} bash -s" <<'REMOTE'
set -euo pipefail
cd "$REL"
npm ci --omit=dev --no-audit --no-fund --silent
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
echo "Running $REL"
REMOTE
