#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Match CI even when the desktop terminal's default Node version differs.
if [[ "$(node -p 'process.versions.node.split(".")[0]')" != 22 ]]; then
  exec npx --yes --package=node@22 -- bash scripts/development.sh "$@"
fi
case "${1:-}" in
  setup)
    npm ci
    npx playwright install chromium
    ;;
  dev) npm run dev ;;
  check)
    npm run format:check
    npm run lint
    npm run typecheck
    npm test
    ;;
  verify)
    # Match CI. No production credentials or hosted target are used.
    unset BASE_URL
    export NEXT_PUBLIC_SUPABASE_URL=https://nightlight-test.supabase.co
    export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test_only
    npm run format:check
    npm run lint
    npm run typecheck
    npm test
    npm run build
    npm run test:e2e
    ;;
  *) echo 'Usage: bash scripts/development.sh {setup|dev|check|verify}' >&2; exit 2 ;;
esac
