#!/usr/bin/env bash
#
# Update the dashboard to the latest version and restart it.
# Run on the Pi:  ./update.sh
#
# Pulls the latest code (hard reset — the repo history may have been rewritten),
# reinstalls dependencies if they changed, and restarts the systemd service.
# Your .env and .token.json are gitignored and left untouched.
#
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVICE_NAME="hubstaff-dashboard"
cd "$APP_DIR"

echo "• Fetching latest…"
git fetch origin

# Reinstall deps only if package files changed.
BEFORE="$(git rev-parse HEAD)"
git reset --hard origin/main
AFTER="$(git rev-parse HEAD)"

if [ "$BEFORE" = "$AFTER" ]; then
  echo "• Already up to date ($AFTER)."
else
  echo "• Updated: $BEFORE -> $AFTER"
  if ! git diff --quiet "$BEFORE" "$AFTER" -- package.json package-lock.json 2>/dev/null; then
    echo "• Dependencies changed — running npm install…"
    npm install --no-audit --no-fund
  fi
fi

# Restart however it's running. Detect the unit with `systemctl cat` (exit 0 iff
# a unit file exists) — `list-unit-files | grep` can miss it when systemctl
# truncates the unit column, which silently skipped the restart before.
if systemctl cat "${SERVICE_NAME}.service" >/dev/null 2>&1; then
  echo "• Restarting service ${SERVICE_NAME}…"
  sudo systemctl restart "${SERVICE_NAME}"
  sleep 1
  if systemctl is-active --quiet "${SERVICE_NAME}"; then
    echo "  ✓ running build ${AFTER:0:7}"
  else
    echo "  ✗ not running — check: journalctl -u ${SERVICE_NAME} -n 30 --no-pager"; exit 1
  fi
else
  echo "• No systemd service found (looked for ${SERVICE_NAME}.service)."
  echo "  Restart manually, or (re)install the service with: ./install.sh"
fi

echo "Done."
