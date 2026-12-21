#!/usr/bin/env bash
# Update the aaPanel VPS to a branch/tag. Run from the app directory:
#   cd ~/projects/clinic_platform/app && ./scripts/deploy-vps.sh [branch]      (default: main)
# Defaults match the live install (PM2 app clinic-platform on 127.0.0.1:3010); override with
# PM2_NAME and HEALTH_URL if yours differs.
#
# Never uses --accept-data-loss: if `prisma db push` would drop data it stops
# and tells you, instead of doing it. Back up first (see docs/DEPLOY_VPS.md §6).
set -euo pipefail

BRANCH="${1:-main}"
PM2_NAME="${PM2_NAME:-clinic-platform}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3010/}"

cd "$(dirname "$0")/.."

[ -f .env.local ] || { echo "app/.env.local is missing — see docs/DEPLOY_VPS.md §2"; exit 1; }
[ -f .env ]       || { echo "app/.env is missing (Prisma CLI + scripts read it)";               exit 1; }
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "There are local edits on the server — commit or stash them first:"; git status --short; exit 1
fi

echo "==> Fetching $BRANCH"
git fetch origin "$BRANCH"
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"
echo "    now at $(git rev-parse --short HEAD): $(git log -1 --pretty=%s)"

echo "==> Installing dependencies"
npm ci

# Build first: the running app keeps serving while this slow step finishes. Everything
# that changes the database then happens in the short stretch right before the restart,
# so the old code never runs against a schema it no longer matches for long.
echo "==> Generating the database client and building"
npx prisma generate
npm run build

echo "==> Removing leftovers of the old OpenEMR integration (idempotent)"
npx prisma db execute --file prisma/cleanup-legacy.sql --schema prisma/schema.prisma

echo "==> Syncing the database schema (additive; refuses destructive changes)"
npx prisma db push

echo "==> Filling default data rows"
npm run post-deploy

echo "==> Restarting $PM2_NAME"
pm2 restart "$PM2_NAME" --update-env || pm2 start "npm run start -- -p 3010 -H 127.0.0.1" --name "$PM2_NAME"
pm2 save >/dev/null

echo "==> Health check"
for i in 1 2 3 4 5 6 7 8 9 10; do
  code=$(curl -s -o /dev/null -w "%{http_code}" "$HEALTH_URL" || true)
  [ "$code" = "200" ] && { echo "    OK (HTTP 200)"; exit 0; }
  sleep 3
done
echo "App did not answer HTTP 200 on $HEALTH_URL — check: pm2 logs $PM2_NAME --lines 80"; exit 1
