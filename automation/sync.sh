#!/bin/bash
# sync.sh — one pass over the Google Sheet (what the 30-minute schedule runs).
# Sets a full PATH because launchd starts jobs with a minimal one.
#   ./automation/sync.sh            normal pass
#   ./automation/sync.sh --ping     test the sheet connection
#   ./automation/sync.sh --dry-run  try rows without writing to the sheet or deploying
export PATH="$HOME/.local/node/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
cd "$(dirname "$0")/.." || exit 1
exec node automation/sheet-sync.mjs "$@"
