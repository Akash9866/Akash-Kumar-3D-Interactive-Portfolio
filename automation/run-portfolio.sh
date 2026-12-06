#!/bin/bash
# run-portfolio.sh — entry point for one portfolio update.
# Sets a full PATH (launchd starts with a minimal one), then runs the Node runner.
#
#   ./automation/run-portfolio.sh --text "Action: ADD
#   Type: certification
#   Title: ...
#   Notes: ..." --dry-run
#
# See run-portfolio.mjs for all options.
export PATH="$HOME/.local/node/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
cd "$(dirname "$0")/.." || exit 1
exec node automation/run-portfolio.mjs "$@"
