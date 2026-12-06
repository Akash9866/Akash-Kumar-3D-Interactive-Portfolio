#!/usr/bin/env bash
# verify.sh — the full gate an update must pass before it can be deployed.
#   1. scope check   (only allowed files changed)
#   2. content check (ids, slugs, duplicates, sitemap/SEO sync, no invented numbers)
#   3. type check    (npm run lint → tsc --noEmit)
#   4. production build (npm run build)
#
# Usage: bash .claude/skills/portfolio-manager/scripts/verify.sh [--notes <file>]
# Exit 0 only if every step passes. Never deploys anything.
set -uo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT" || exit 1
HERE=".claude/skills/portfolio-manager/scripts"
fail=0
LOG="$(mktemp -t pm-verify)"
step() { printf '\n── %s ──\n' "$1"; }

step "1/4 Scope check"
node "$HERE/check-scope.mjs" || fail=1

step "2/4 Content validation"
npx --no-install tsx "$HERE/validate.ts" "$@" || fail=1

step "3/4 Type check"
npm run --silent lint >"$LOG" 2>&1 && echo "PASS" || { echo "FAIL"; tail -30 "$LOG"; fail=1; }

step "4/4 Production build"
npm run --silent build >"$LOG" 2>&1 && echo "PASS" || { echo "FAIL"; tail -30 "$LOG"; fail=1; }

echo
if [ "$fail" -eq 0 ]; then echo "VERIFY: PASS — safe to deploy"; else echo "VERIFY: FAIL — do not deploy"; fi
exit "$fail"
