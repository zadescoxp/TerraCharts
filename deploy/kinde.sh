#!/usr/bin/env bash
# Puts the Kinde settings on the server and in .env.local. Asks for the client
# secret without showing it. Issuer and client ID come from .env.local.
#   SERVER=terra@1.2.3.4 SITE=https://example.com deploy/kinde.sh
set -euo pipefail
# Settings can be kept in deploy/.env, which is not committed.
ENV="$(dirname "$0")/.env"; if [ -f "$ENV" ]; then set -a; . "$ENV"; set +a; fi
: "${SERVER:?}" "${SITE:?}"
cd "$(dirname "$0")/.."
value() { sed -n "s/^$1=//p" .env.local | tail -1 | tr -d "\"'\r"; }
ISSUER="$(value KINDE_ISSUER_URL)" ID="$(value KINDE_CLIENT_ID)"
: "${ISSUER:?missing in .env.local}" "${ID:?missing in .env.local}"

read -rsp "Paste the new Kinde client secret (it stays hidden), then press Enter: " SECRET; echo
[[ "$SECRET" =~ ^[A-Za-z0-9_-]{20,}$ ]] || { echo "That does not look like a client secret. Nothing was changed." >&2; exit 1; }

printf '%s\n' "KINDE_ISSUER_URL=$ISSUER" "KINDE_CLIENT_ID=$ID" "KINDE_CLIENT_SECRET=$SECRET" \
  "KINDE_SITE_URL=$SITE" "KINDE_POST_LOGIN_REDIRECT_URL=$SITE" "KINDE_POST_LOGOUT_REDIRECT_URL=$SITE" |
  ${SSH:-ssh} ${SSH_OPTS:-} "$SERVER" "sudo bash -c '
    set -e; umask 077; cd /etc/terracharts
    { grep -v ^KINDE_ env || true; cat; } > env.new
    chown root:terracharts env.new; chmod 640 env.new; mv env.new env
    systemctl restart terracharts
    for i in \$(seq 60); do curl -sf -o /dev/null http://127.0.0.1:3300/api/health && exit 0; sleep 1; done
    echo \"The app did not start again.\" >&2; exit 1'"

# awk reads the secret from the environment, so it never appears in a process list.
TMP="$(mktemp .env.local.XXXXXX)"; trap 'rm -f "$TMP"' EXIT
NEW="$SECRET" awk '/^KINDE_CLIENT_SECRET=/ { print "KINDE_CLIENT_SECRET=" ENVIRON["NEW"]; next } { print }' .env.local > "$TMP"
mv "$TMP" .env.local
echo "Done. Sign-in now uses Kinde at $SITE"
