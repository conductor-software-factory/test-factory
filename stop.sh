#!/usr/bin/env bash
cd "$(dirname "$0")"
if [ -f .run/site.pid ]; then
  pid="$(cat .run/site.pid)"
  if kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null
    for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$pid" 2>/dev/null || break; sleep 0.3; done
    kill -9 "$pid" 2>/dev/null
  fi
  rm -f .run/site.pid
fi
exit 0
