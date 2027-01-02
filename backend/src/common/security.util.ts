import { BadRequestException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import type { Request } from 'express';
import { DbService } from '../db/db.service';

export interface SecurityPolicy {
  min_length: number;
  require_uppercase: boolean;
  require_lowercase: boolean;
  require_number: boolean;
  require_symbol: boolean;
  password_history_count: number;
  password_rotation_days: number;
  max_failed_logins: number;
  lockout_minutes: number;
  alert_new_device: boolean;
  updated_at?: string | null;
}

export const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  min_length: 10,
  require_uppercase: true,
  require_lowercase: true,
  require_number: true,
  require_symbol: true,
  password_history_count: 5,
  password_rotation_days: 90,
  max_failed_logins: 5,
  lockout_minutes: 15,
  alert_new_device: true,
};

const COMMON_WEAK_PASSWORDS = new Set([
  'password',
  'password123',
  'password@123',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty123',
  'qwertyuiop',
  'admin123',
  'admin@123',
  'welcome123',
  'earthfoam',
  'earthfoam123',
  'earthfoam@123',
  'changeme',
  'letmein123',
]);

let securityTablesReady = false;

export async function ensureSecurityTables(db: DbService): Promise<void> {
  if (securityTablesReady) return;

  await db.execute(`
    CREATE TABLE IF NOT EXISTS crm_security_policy (
      id TINYINT NOT NULL PRIMARY KEY,
      min_length INT NOT NULL DEFAULT 10,
      require_uppercase TINYINT(1) NOT NULL DEFAULT 1,
      require_lowercase TINYINT(1) NOT NULL DEFAULT 1,
      require_number TINYINT(1) NOT NULL DEFAULT 1,
      require_symbol TINYINT(1) NOT NULL DEFAULT 1,
      password_history_count INT NOT NULL DEFAULT 5,
      password_rotation_days INT NOT NULL DEFAULT 90,
      max_failed_logins INT NOT NULL DEFAULT 5,
      lockout_minutes INT NOT NULL DEFAULT 15,
      alert_new_device TINYINT(1) NOT NULL DEFAULT 1,
      updated_by BIGINT UNSIGNED NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await db.execute(`INSERT IGNORE INTO crm_security_policy (id) VALUES (1)`);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS crm_password_history (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_pw_hist_user (user_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS crm_user_devices (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      device_hash VARCHAR(64) NOT NULL,
      user_agent VARCHAR(255) NULL,
      ip_address VARCHAR(64) NULL,
      first_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      is_trusted TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (id),
      UNIQUE KEY uq_user_device (user_id, device_hash),
      KEY idx_user_devices_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS crm_security_audit_logs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      event_type VARCHAR(64) NOT NULL,
      severity ENUM('INFO', 'WARNING', 'CRITICAL') NOT NULL DEFAULT 'INFO',
      actor_user_id BIGINT UNSIGNED NULL,
      actor_email VARCHAR(255) NULL,
      target_type VARCHAR(64) NULL,
      target_id VARCHAR(64) NULL,
      target_label VARCHAR(255) NULL,
      ip_address VARCHAR(64) NULL,
      user_agent VARCHAR(255) NULL,
      details_json TEXT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_sec_audit_created (created_at),
      KEY idx_sec_audit_event (event_type, created_at),
      KEY idx_sec_audit_actor (actor_user_id, created_at),
      KEY idx_sec_audit_severity (severity, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  securityTablesReady = true;
}

export async function getSecurityPolicy(db: DbService): Promise<SecurityPolicy> {
  await ensureSecurityTables(db);
  const rows = await db.query<any[]>(`SELECT * FROM crm_security_policy WHERE id = 1 LIMIT 1`);
  const r = rows?.[0];
  if (!r) return { ...DEFAULT_SECURITY_POLICY };
  return {
    min_length: Math.max(8, Math.min(64, Number(r.min_length || 10))),
    require_uppercase: Boolean(r.require_uppercase),
    require_lowercase: Boolean(r.require_lowercase),
    require_number: Boolean(r.require_number),
    require_symbol: Boolean(r.require_symbol),
    password_history_count: Math.max(0, Math.min(24, Number(r.password_history_count ?? 5))),
    password_rotation_days: Math.max(0, Math.min(365, Number(r.password_rotation_days ?? 90))),
    max_failed_logins: Math.max(3, Math.min(20, Number(r.max_failed_logins ?? 5))),
    lockout_minutes: Math.max(1, Math.min(1440, Number(r.lockout_minutes ?? 15))),
    alert_new_device: Boolean(r.alert_new_device),
    updated_at: r.updated_at || null,
  };
}

export async function updateSecurityPolicy(
  db: DbService,
  patch: Partial<SecurityPolicy>,
  actorUserId: number,
): Promise<SecurityPolicy> {
  const current = await getSecurityPolicy(db);
  const next: SecurityPolicy = {
    min_length:
      patch.min_length !== undefined
        ? Math.max(8, Math.min(64, Math.floor(Number(patch.min_length) || 10)))
        : current.min_length,
    require_uppercase:
      patch.require_uppercase !== undefined ? Boolean(patch.require_uppercase) : current.require_uppercase,
    require_lowercase:
      patch.require_lowercase !== undefined ? Boolean(patch.require_lowercase) : current.require_lowercase,
    require_number:
      patch.require_number !== undefined ? Boolean(patch.require_number) : current.require_number,
    require_symbol:
      patch.require_symbol !== undefined ? Boolean(patch.require_symbol) : current.require_symbol,
    password_history_count:
      patch.password_history_count !== undefined
        ? Math.max(0, Math.min(24, Math.floor(Number(patch.password_history_count) || 0)))
        : current.password_history_count,
    password_rotation_days:
      patch.password_rotation_days !== undefined
        ? Math.max(0, Math.min(365, Math.floor(Number(patch.password_rotation_days) || 0)))
        : current.password_rotation_days,
    max_failed_logins:
      patch.max_failed_logins !== undefined
        ? Math.max(3, Math.min(20, Math.floor(Number(patch.max_failed_logins) || 5)))
        : current.max_failed_logins,
    lockout_minutes:
      patch.lockout_minutes !== undefined
        ? Math.max(1, Math.min(1440, Math.floor(Number(patch.lockout_minutes) || 15)))
        : current.lockout_minutes,
    alert_new_device:
      patch.alert_new_device !== undefined ? Boolean(patch.alert_new_device) : current.alert_new_device,
  };

  await db.execute(
    `UPDATE crm_security_policy
     SET min_length = ?, require_uppercase = ?, require_lowercase = ?, require_number = ?,
         require_symbol = ?, password_history_count = ?, password_rotation_days = ?,
         max_failed_logins = ?, lockout_minutes = ?, alert_new_device = ?, updated_by = ?
     WHERE id = 1`,
    [
      next.min_length,
      next.require_uppercase ? 1 : 0,
      next.require_lowercase ? 1 : 0,
      next.require_number ? 1 : 0,
      next.require_symbol ? 1 : 0,
      next.password_history_count,
      next.password_rotation_days,
      next.max_failed_logins,
      next.lockout_minutes,
      next.alert_new_device ? 1 : 0,
      actorUserId,
    ],
  );

  return getSecurityPolicy(db);
}

export function validatePasswordAgainstPolicy(password: string, policy: SecurityPolicy): void {
  const pw = String(password || '');
  const issues: string[] = [];

  if (pw.length < policy.min_length) {
    issues.push(`at least ${policy.min_length} characters`);
  }
  if (pw.length > 128) {
    issues.push('at most 128 characters');
  }
  if (policy.require_uppercase && !/[A-Z]/.test(pw)) {
    issues.push('at least one uppercase letter (A-Z)');
  }
  if (policy.require_lowercase && !/[a-z]/.test(pw)) {
    issues.push('at least one lowercase letter (a-z)');
  }
  if (policy.require_number && !/[0-9]/.test(pw)) {
    issues.push('at least one number (0-9)');
  }
  if (policy.require_symbol && !/[^A-Za-z0-9\s]/.test(pw)) {
    issues.push('at least one special symbol (e.g. !@#$%)');
  }

  const lower = pw.trim().toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lower)) {
    issues.push('not a commonly breached or predictable password');
  }

  if (issues.length > 0) {
    throw new BadRequestException(`Password does not meet security policy: must contain ${issues.join(', ')}.`);
  }
}

export async function assertPasswordNotReused(
  db: DbService,
  userId: number,
  plainPassword: string,
  currentHash: string | null | undefined,
  historyCount: number,
): Promise<void> {
  if (currentHash && (await bcrypt.compare(plainPassword, currentHash))) {
    throw new BadRequestException('New password cannot be the same as your current password.');
  }
  if (historyCount <= 0) return;

  await ensureSecurityTables(db);
  const rows = await db.query<any[]>(
    `SELECT password_hash FROM crm_password_history WHERE user_id = ? ORDER BY id DESC LIMIT ?`,
    [userId, historyCount],
  );
  for (const r of rows || []) {
    if (r?.password_hash && (await bcrypt.compare(plainPassword, r.password_hash))) {
      throw new BadRequestException(
        `You cannot reuse any of your last ${historyCount} passwords.`,
      );
    }
  }
}

export async function recordPasswordHistory(
  db: DbService,
  userId: number,
  passwordHash: string,
): Promise<void> {
  await ensureSecurityTables(db);
  await db.execute(
    `INSERT INTO crm_password_history (user_id, password_hash) VALUES (?, ?)`,
    [userId, passwordHash],
  );
}

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  deviceHash: string | null;
}

export function extractRequestMeta(req?: Request | null): RequestMeta {
  if (!req) return { ip: null, userAgent: null, deviceHash: null };
  // Prefer Nginx's non-spoofable X-Real-IP ($remote_addr), then the right-most X-Forwarded-For hop
  const realIp = req.headers?.['x-real-ip'];
  const xff = req.headers?.['x-forwarded-for'];
  const xffLast = Array.isArray(xff)
    ? xff[xff.length - 1]
    : typeof xff === 'string'
      ? xff.split(',').pop()
      : '';
  const rawIp =
    (Array.isArray(realIp) ? realIp[0] : realIp) ||
    xffLast ||
    req.ip ||
    req.socket?.remoteAddress ||
    '';
  const ip = String(rawIp || '').trim().slice(0, 64) || null;
  const ua = String(req.headers?.['user-agent'] || '').trim().slice(0, 255) || null;
  const deviceHash = ua
    ? crypto.createHash('sha256').update(ua).digest('hex').slice(0, 32)
    : null;
  return { ip, userAgent: ua, deviceHash };
}

function redactSensitiveKeys(obj: any): any {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(redactSensitiveKeys);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (/password|token|secret|hash|authorization/i.test(k)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactSensitiveKeys(v);
    }
  }
  return out;
}

export interface SecurityAuditPayload {
  eventType: string;
  severity?: 'INFO' | 'WARNING' | 'CRITICAL';
  actorUserId?: number | null;
  actorEmail?: string | null;
  targetType?: string | null;
  targetId?: string | number | null;
  targetLabel?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  details?: Record<string, any> | null;
}

export async function logSecurityEvent(
  db: DbService,
  payload: SecurityAuditPayload,
): Promise<void> {
  try {
    await ensureSecurityTables(db);
    const detailsJson = payload.details
      ? JSON.stringify(redactSensitiveKeys(payload.details)).slice(0, 2000)
      : null;
    await db.execute(
      `INSERT INTO crm_security_audit_logs
        (event_type, severity, actor_user_id, actor_email, target_type, target_id, target_label, ip_address, user_agent, details_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(payload.eventType).slice(0, 64),
        payload.severity || 'INFO',
        payload.actorUserId ?? null,
        payload.actorEmail ? String(payload.actorEmail).slice(0, 255) : null,
        payload.targetType ? String(payload.targetType).slice(0, 64) : null,
        payload.targetId !== undefined && payload.targetId !== null
          ? String(payload.targetId).slice(0, 64)
          : null,
        payload.targetLabel ? String(payload.targetLabel).slice(0, 255) : null,
        payload.ip ? String(payload.ip).slice(0, 64) : null,
        payload.userAgent ? String(payload.userAgent).slice(0, 255) : null,
        detailsJson,
      ],
    );
  } catch {
    // Never break a user request if audit logging fails
  }
}

const OFF_TOPIC_PROSPECTING_RE =
  /\b(job|jobs|career|hiring|vacancy|vacancies|resume|cv|interview|freelance|part[- ]?time|salary|dating|girlfriend|boyfriend|tinder|crypto|bitcoin|forex|betting|casino|gambling|homework|essay|assignment|recipe|cooking|movie|netflix|anime|gaming|cheat|hack|cracked|torrent|porn|nsfw|astrology|horoscope)\b/i;

const OFF_TOPIC_GREETING_RE =
  /\b(my\s+(wife|husband|girlfriend|boyfriend|mom|dad|mother|father|sister|brother|cousin|son|daughter|friend)|happy\s+birthday|wedding\s+invitation|baby\s+shower|anniversary\s+to\s+my|selfie|portrait\s+of\s+me|anime|meme|crypto|bitcoin|nsfw|porn|gambling)\b/i;

export function validateAiBusinessIntent(
  text: string | null | undefined,
  mode: 'prospecting' | 'greeting',
): { allowed: boolean; reason?: string } {
  const clean = String(text || '').trim();
  if (!clean) return { allowed: true };

  if (mode === 'prospecting' && OFF_TOPIC_PROSPECTING_RE.test(clean)) {
    return {
      allowed: false,
      reason:
        'AI Prospecting is restricted to Earthfoam business, bedding, furniture, and hospitality leads.',
    };
  }

  if (mode === 'greeting' && OFF_TOPIC_GREETING_RE.test(clean)) {
    return {
      allowed: false,
      reason:
        'Greeting AI is restricted to Earthfoam business holidays, seasonal wishes, and client communications.',
    };
  }

  return { allowed: true };
}
