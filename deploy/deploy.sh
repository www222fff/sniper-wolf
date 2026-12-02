#!/usr/bin/env bash
# Build and publish to https://bunker.hashneuron.space (nginx container behind the "bunker" Cloudflare tunnel).
set -euo pipefail
cd "$(dirname "$0")/.."
# deploy/.env (not committed) sets DEPLOY_HOST=user@server and optionally DEPLOY_URL
[ -f deploy/.env ] && . deploy/.env
HOST=${DEPLOY_HOST:?set DEPLOY_HOST in deploy/.env}
URL=${DEPLOY_URL:-https://bunker.hashneuron.space/}
npx vite build
rsync -az --delete dist deploy/nginx.conf "$HOST":~/apps/sniper-wolf/
ssh "$HOST" 'sudo docker restart sniper-wolf >/dev/null && sleep 1 && curl -s -o /dev/null -w "local %{http_code}\n" http://127.0.0.1:8090/'
curl -s -o /dev/null -w "public %{http_code}\n" "$URL"
