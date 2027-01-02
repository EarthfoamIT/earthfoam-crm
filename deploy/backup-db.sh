#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="/var/backups/earthfoam-crm"
DATE="$(date +%Y-%m-%d_%H%M)"
FILE="${BACKUP_DIR}/earthfoam_crm_${DATE}.sql.gz"
S3_BUCKET="${CRM_BACKUP_S3_BUCKET:-}"

mkdir -p "${BACKUP_DIR}"

mysqldump --single-transaction --no-tablespaces --routines --triggers \
  -u "${DB_USERNAME:-earthfoam_crm}" -p"${DB_PASSWORD}" \
  "${DB_DATABASE:-earthfoam_crm}" | gzip > "${FILE}"

# Keep 14 days locally
find "${BACKUP_DIR}" -name "earthfoam_crm_*.sql.gz" -mtime +14 -delete

# Optional offsite upload to S3 (set CRM_BACKUP_S3_BUCKET=s3://your-bucket/crm-backups)
if [ -n "${S3_BUCKET}" ]; then
  aws s3 cp "${FILE}" "${S3_BUCKET}/"
fi

echo "Backup complete: ${FILE}"
