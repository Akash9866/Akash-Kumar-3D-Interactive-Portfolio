#!/bin/bash
# install-schedule.sh — turn the 30-minute sheet sync on (or off with --remove).
set -euo pipefail
LABEL="com.portfolio-agent.sync"
DEST="$HOME/Library/LaunchAgents/$LABEL.plist"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"

if [ "${1:-}" = "--remove" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$DEST"
  echo "Schedule removed."
  exit 0
fi

mkdir -p "$HOME/Library/LaunchAgents" "$HOME/.portfolio-agent/logs"
sed -e "s#REPO_PATH#$REPO#g" -e "s#HOME_PATH#$HOME#g" "$REPO/automation/launchd/$LABEL.plist" > "$DEST"
plutil -lint "$DEST" >/dev/null
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$DEST"
echo "Schedule installed: sheet sync every 30 minutes (and at login)."
echo "Logs: ~/.portfolio-agent/logs/sheet-sync.log"
