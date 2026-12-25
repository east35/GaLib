#!/bin/sh
# Pull latest and rebuild on this box. Replaces the NAS git-hang workflow.
set -e
cd "$(dirname "$0")"
# Pin the branch. A bare `git pull` follows whatever is checked out, so a tree
# left on a feature branch keeps deploying THAT branch and still reports success.
git checkout main
git pull --ff-only origin main
docker compose -f compose.box.yml up -d --build
docker image prune -f >/dev/null 2>&1 || true
echo "GaLib updated -> https://galib.razerblade.dev"
