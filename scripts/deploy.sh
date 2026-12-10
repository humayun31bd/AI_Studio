#!/usr/bin/env bash
# Run as the site user on the VPS: bash ~/app/scripts/deploy.sh
set -euo pipefail
source ~/.nvm/nvm.sh >/dev/null
cd ~/app
pnpm install --frozen-lockfile=false
(cd packages/db && npx prisma generate && npx prisma migrate deploy)
(cd apps/web && pnpm build)
pm2 startOrReload ecosystem.config.cjs --update-env
pm2 save
sleep 5
pm2 ls --no-color
curl -s -o /dev/null -w 'local /bn/login -> %{http_code}\n' http://127.0.0.1:3000/bn/login
