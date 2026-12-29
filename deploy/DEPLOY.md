# Earthfoam CRM — AWS Production Deployment Guide (Option A1)

- **Domain**: `https://sales.earthfoam.lk` *(kept separate from `crm.earthfoam.lk`, which is already in use)*
- **Architecture (Option A1 — Demo / Phase 1)**: Single AWS EC2 `t3.small` (2 vCPU, 2 GB RAM, Ubuntu 24.04, `ap-south-1` or `ap-southeast-1`) running MySQL 8, NestJS API (`127.0.0.1:4200`), and Nginx serving the React static build + `/api` reverse proxy with Let's Encrypt HTTPS.
- **Upgrade Path (Option A2)**: Later move `earthfoam_crm` MySQL to AWS RDS `db.t4g.micro` and update `DB_HOST` in `backend/.env` with zero code changes.

---

## 1. Provision EC2 & DNS
1. Launch an **Ubuntu 24.04 LTS** `t3.small` instance with **30 GB gp3** EBS storage.
2. Security Group inbound rules:
   - `22` (SSH) from your IP
   - `80` (HTTP) from `0.0.0.0/0`
   - `443` (HTTPS) from `0.0.0.0/0`
3. Assign an **Elastic IP** and point **`sales.earthfoam.lk`** (A record) to that Elastic IP in your `.lk` DNS panel.

---

## 2. Install Runtime, MySQL 8, Nginx & PM2
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y nginx mysql-server certbot python3-certbot-nginx git curl

# Node.js 22 LTS + PM2
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2
```

---

## 3. Create MySQL 8 Database & Load Schema
```bash
sudo mysql -e "
CREATE DATABASE earthfoam_crm CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'earthfoam_crm'@'localhost' IDENTIFIED BY 'CHANGE_ME_STRONG_DB_PASSWORD';
GRANT ALL PRIVILEGES ON earthfoam_crm.* TO 'earthfoam_crm'@'localhost';
FLUSH PRIVILEGES;
"
```

---

## 4. Deploy Code & Build Production Artifacts
```bash
sudo mkdir -p /var/www/earthfoam-crm
sudo chown -R $USER:$USER /var/www/earthfoam-crm
# Copy or git clone repository into /var/www/earthfoam-crm

cd /var/www/earthfoam-crm
mysql -u earthfoam_crm -p earthfoam_crm < schema.sql

# Backend setup
cd /var/www/earthfoam-crm/backend
cp ../deploy/.env.production.example .env
# Edit .env with generated secrets: openssl rand -hex 32
npm ci
npm run build

# Frontend build (served statically by Nginx)
cd /var/www/earthfoam-crm/frontend
npm ci
npm run build
```

---

## 5. Start Backend with PM2 & Configure Nginx + HTTPS
```bash
cd /var/www/earthfoam-crm/backend
pm2 start ../deploy/ecosystem.config.cjs
pm2 save
pm2 startup   # run the printed sudo command

# Nginx + SSL
sudo cp /var/www/earthfoam-crm/deploy/nginx-crm.conf /etc/nginx/sites-available/sales.earthfoam.lk
sudo ln -sf /etc/nginx/sites-available/sales.earthfoam.lk /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

sudo certbot --nginx -d sales.earthfoam.lk
```

---

## 6. Connect Live ERP Bridge (`api.earthfoam.lk`)
1. Deploy `/home/ubuntu/api/src/crm-bridge/` and `app.module.ts` onto `api.earthfoam.lk`.
2. Add the exact same `CRM_BRIDGE_API_KEY` and `CRM_BRIDGE_HMAC_SECRET` to `/home/ubuntu/api/.env` on the ERP API server and restart it.
3. In CRM (`https://sales.earthfoam.lk`), log in as Super Admin → **Settings → ERP Sync → Sync Existing ERP Customers**.

---

## 7. Daily MySQL Backup Cron (Option A1)
```bash
chmod +x /var/www/earthfoam-crm/deploy/backup-db.sh
# Add to crontab (2:00 AM daily):
# 0 2 * * * DB_PASSWORD='CHANGE_ME_STRONG_DB_PASSWORD' /var/www/earthfoam-crm/deploy/backup-db.sh >> /var/log/crm-backup.log 2>&1
```

---

## 8. CI/CD Auto-Deployment (GitHub Actions)
- Pushing to `main` on `EarthfoamIT/earthfoam-crm` triggers `.github/workflows/deploy.yml`:
  1. Typechecks and builds `backend/` and `frontend/`.
  2. Rsyncs `backend/dist`, `frontend/dist`, and `deploy/` to `122.248.252.205:/var/www/earthfoam-crm/`.
  3. Installs production dependencies and reloads `earthfoam-crm-api` via PM2.
- Required GitHub Actions secrets: `EC2_HOST`, `EC2_USER`, `EC2_SSH_KEY`.
