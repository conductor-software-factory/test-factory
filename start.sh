#!/usr/bin/env bash
set -u
cd "$(dirname "$0")"

# Load .env without overriding variables already set in the environment.
if [ -f .env ]; then
  while IFS='=' read -r k v; do
    case "$k" in ''|\#*) continue ;; esac
    k="${k#export }"
    [ -z "${!k:-}" ] && export "$k=$v"
  done < .env
fi
SITE_PORT="${SITE_PORT:-18400}"
export SITE_PORT

mkdir -p .run
if [ -f .run/site.pid ] && kill -0 "$(cat .run/site.pid)" 2>/dev/null; then
  kill "$(cat .run/site.pid)" 2>/dev/null
  sleep 1
fi

node scripts/build.mjs || exit 1

node server.mjs > .run/site.log 2>&1 &
echo $! > .run/site.pid

for _ in $(seq 1 60); do
  if curl -fs -o /dev/null "http://127.0.0.1:$SITE_PORT/"; then
    echo "READY site http://127.0.0.1:$SITE_PORT/"
    exit 0
  fi
  if ! kill -0 "$(cat .run/site.pid)" 2>/dev/null; then break; fi
  sleep 0.5
done
echo "ERROR site did not become ready; log tail:" >&2
tail -n 30 .run/site.log >&2
exit 1
