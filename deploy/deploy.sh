#!/usr/bin/env bash
set -euo pipefail

KEY="/home/ubuntu/.ssh/earthfoam-sales-crm-key.pem"
HOST="122.248.252.205"
USER="ubuntu"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "Syncing code to ${HOST}..."
rsync -az --delete \
  --exclude 'node_modules' --exclude '.env' --exclude 'dist' --exclude '.git' \
  -e "ssh -o StrictHostKeyChecking=no -i ${KEY}" \
  "${ROOT_DIR}/" "${USER}@${HOST}:/var/www/earthfoam-crm/"

echo "Building & reloading on ${HOST}..."
ssh -o StrictHostKeyChecking=no -i "${KEY}" "${USER}@${HOST}" '
  set -euo pipefail
  export NODE_OPTIONS="--max-old-space-size=3072"
  cd /var/www/earthfoam-crm/backend && npm ci --no-audit --no-fund && npm run build
  cd /var/www/earthfoam-crm/frontend && npm ci --no-audit --no-fund && npm run build
  cd /var/www/earthfoam-crm/backend && pm2 reload earthfoam-crm-api || pm2 start /var/www/earthfoam-crm/deploy/ecosystem.config.cjs
  sudo nginx -t && sudo systemctl reload nginx
'
echo "Live deploy complete: https://sales.earthfoam.lk"
