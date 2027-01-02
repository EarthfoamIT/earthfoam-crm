import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import type { Request } from 'express';
import { google } from 'googleapis';
import jwt from 'jsonwebtoken';
import { encryptSecret } from '../common/crypto.util';
import { sanitizeRichHtml } from '../common/html.util';
import { getRequiredJwtSecret } from '../common/jwt.util';
import {
  RequestMeta,
  SecurityPolicy,
  assertPasswordNotReused,
  ensureSecurityTables,
  extractRequestMeta,
  getSecurityPolicy,
  logSecurityEvent,
  recordPasswordHistory,
  validatePasswordAgainstPolicy,
} from '../common/security.util';
import { parseUserPermissions } from '../common/visibility.util';
import { DbService } from '../db/db.service';

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly loginAttemptsByIp = new Map<string, number[]>();

  constructor(
    private readonly db: DbService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    getRequiredJwtSecret(this.config);
  }

  private assertLoginRateLimit(ip: string | null) {
    const key = ip || 'unknown';
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const recent = (this.loginAttemptsByIp.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= 15) {
      throw new HttpException(
        'Too many login attempts from this IP. Please wait 15 minutes and try again.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    recent.push(now);
    this.loginAttemptsByIp.set(key, recent);
  }

  private computePasswordExpired(user: any, policy: SecurityPolicy): boolean {
    if (Number(user?.must_change_password) === 1) return true;
    if (!user?.password_hash || policy.password_rotation_days <= 0) return false;
    if (!user?.password_changed_at) return false;
    const changedMs = new Date(user.password_changed_at).getTime();
    if (!Number.isFinite(changedMs)) return false;
    const ageDays = (Date.now() - changedMs) / (24 * 60 * 60 * 1000);
    return ageDays >= policy.password_rotation_days;
  }

  private async recordAndCheckDevice(
    userId: number,
    email: string,
    meta: RequestMeta,
    alertEnabled: boolean,
  ): Promise<{ ip: string | null; user_agent: string | null; detected_at: string } | null> {
    if (!meta.deviceHash) return null;
    await ensureSecurityTables(this.db);
    const existingDevices = await this.db.query<any[]>(
      `SELECT id, device_hash FROM crm_user_devices WHERE user_id = ?`,
      [userId],
    );
    const matched = (existingDevices || []).find((d) => d.device_hash === meta.deviceHash);
    if (matched) {
      await this.db.execute(
        `UPDATE crm_user_devices SET last_seen_at = NOW(), ip_address = COALESCE(?, ip_address) WHERE id = ?`,
        [meta.ip, matched.id],
      );
      return null;
    }

    await this.db.execute(
      `INSERT IGNORE INTO crm_user_devices (user_id, device_hash, user_agent, ip_address)
       VALUES (?, ?, ?, ?)`,
      [userId, meta.deviceHash, meta.userAgent, meta.ip],
    );

    // Only alert if the user already had at least 1 known device before this sign-in
    if (alertEnabled && (existingDevices || []).length > 0) {
      await logSecurityEvent(this.db, {
        eventType: 'AUTH_NEW_DEVICE_LOGIN',
        severity: 'WARNING',
        actorUserId: userId,
        actorEmail: email,
        targetType: 'USER',
        targetId: userId,
        targetLabel: email,
        ip: meta.ip,
        userAgent: meta.userAgent,
        details: { device_hash: meta.deviceHash },
      });
      return {
        ip: meta.ip,
        user_agent: meta.userAgent,
        detected_at: new Date().toISOString(),
      };
    }

    return null;
  }

  async login(emailRaw: string, passwordRaw: string, req?: Request) {
    const email = String(emailRaw || '').trim().toLowerCase();
    const password = String(passwordRaw || '');
    if (!email || !password) {
      throw new BadRequestException('Email and password are required.');
    }

    const meta = extractRequestMeta(req);
    this.assertLoginRateLimit(meta.ip);
    const policy = await getSecurityPolicy(this.db);

    const rows = await this.db.query<any[]>(
      `SELECT id, email, full_name, role, erp_company_id, erp_user_id, auth_provider, password_hash,
              password_changed_at, must_change_password, failed_login_attempts, locked_until,
              managed_regions, managed_countries, permissions_json, signature_html, is_active
       FROM crm_users WHERE LOWER(email) = ? LIMIT 1`,
      [email],
    );
    const user = rows?.[0];
    if (!user || !user.is_active) {
      await logSecurityEvent(this.db, {
        eventType: 'AUTH_LOGIN_FAILED',
        severity: 'WARNING',
        actorEmail: email,
        targetType: 'USER',
        targetLabel: email,
        ip: meta.ip,
        userAgent: meta.userAgent,
        details: { reason: !user ? 'unknown_email' : 'inactive_account' },
      });
      throw new UnauthorizedException('Invalid credentials or inactive account.');
    }

    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      const minsLeft = Math.max(
        1,
        Math.ceil((new Date(user.locked_until).getTime() - Date.now()) / 60_000),
      );
      await logSecurityEvent(this.db, {
        eventType: 'AUTH_LOGIN_BLOCKED_LOCKED',
        severity: 'WARNING',
        actorUserId: Number(user.id),
        actorEmail: user.email,
        targetType: 'USER',
        targetId: user.id,
        targetLabel: user.email,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException(
        `Account is temporarily locked due to repeated failed logins. Try again in ${minsLeft} minute(s) or contact your Admin.`,
      );
    }

    if (!user.password_hash) {
      throw new UnauthorizedException('This account uses Google Sign-In.');
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      const nextAttempts = Number(user.failed_login_attempts || 0) + 1;
      const shouldLock = nextAttempts >= policy.max_failed_logins;
      if (shouldLock) {
        await this.db.execute(
          `UPDATE crm_users
           SET failed_login_attempts = ?, locked_until = DATE_ADD(NOW(), INTERVAL ? MINUTE)
           WHERE id = ?`,
          [nextAttempts, policy.lockout_minutes, user.id],
        );
        await logSecurityEvent(this.db, {
          eventType: 'AUTH_ACCOUNT_LOCKED',
          severity: 'CRITICAL',
          actorUserId: Number(user.id),
          actorEmail: user.email,
          targetType: 'USER',
          targetId: user.id,
          targetLabel: user.email,
          ip: meta.ip,
          userAgent: meta.userAgent,
          details: { attempts: nextAttempts, lockout_minutes: policy.lockout_minutes },
        });
        throw new UnauthorizedException(
          `Too many failed login attempts. Your account has been locked for ${policy.lockout_minutes} minutes.`,
        );
      } else {
        await this.db.execute(
          `UPDATE crm_users SET failed_login_attempts = ? WHERE id = ?`,
          [nextAttempts, user.id],
        );
        await logSecurityEvent(this.db, {
          eventType: 'AUTH_LOGIN_FAILED',
          severity: 'WARNING',
          actorUserId: Number(user.id),
          actorEmail: user.email,
          targetType: 'USER',
          targetId: user.id,
          targetLabel: user.email,
          ip: meta.ip,
          userAgent: meta.userAgent,
          details: { attempts: nextAttempts, max_attempts: policy.max_failed_logins },
        });
      }
      throw new UnauthorizedException('Invalid credentials.');
    }

    await this.db.execute(
      `UPDATE crm_users
       SET last_login_at = NOW(), failed_login_attempts = 0, locked_until = NULL
       WHERE id = ?`,
      [user.id],
    );

    const newDeviceAlert = await this.recordAndCheckDevice(
      Number(user.id),
      user.email,
      meta,
      policy.alert_new_device,
    );

    await logSecurityEvent(this.db, {
      eventType: 'AUTH_LOGIN_SUCCESS',
      severity: 'INFO',
      actorUserId: Number(user.id),
      actorEmail: user.email,
      targetType: 'USER',
      targetId: user.id,
      targetLabel: user.email,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    const teams = await this.db.query<any[]>(
      `SELECT t.id, t.name, t.region, tm.team_role
       FROM crm_team_members tm
       INNER JOIN crm_teams t ON t.id = tm.team_id
       WHERE tm.user_id = ?`,
      [user.id],
    );

    const token = jwt.sign(
      { sub: Number(user.id), email: user.email, role: user.role },
      getRequiredJwtSecret(this.config),
      { expiresIn: this.config.get<string>('JWT_EXPIRES_IN', '7d') as any },
    );

    const passwordExpired = this.computePasswordExpired(user, policy);

    return {
      token,
      new_device_alert: newDeviceAlert,
      user: {
        id: Number(user.id),
        email: user.email,
        full_name: user.full_name,
        role: user.role,
        erp_company_id: user.erp_company_id !== null ? Number(user.erp_company_id) : null,
        erp_user_id: user.erp_user_id !== null ? Number(user.erp_user_id) : null,
        auth_provider: user.auth_provider,
        password_expired: passwordExpired,
        must_change_password: Boolean(user.must_change_password),
        managed_regions: user.managed_regions,
        managed_countries: user.managed_countries,
        permissions: parseUserPermissions(user.role, user.permissions_json),
        signature_html: user.signature_html,
        teams,
      },
    };
  }

  async getProfile(userId: number) {
    const policy = await getSecurityPolicy(this.db);
    const rows = await this.db.query<any[]>(
      `SELECT id, email, full_name, role, erp_company_id, erp_user_id, auth_provider,
              password_hash, password_changed_at, must_change_password,
              managed_regions, managed_countries, permissions_json, signature_html, last_login_at
       FROM crm_users WHERE id = ? LIMIT 1`,
      [userId],
    );
    const user = rows?.[0];
    if (!user) throw new UnauthorizedException('User not found.');
    const teams = await this.db.query<any[]>(
      `SELECT t.id, t.name, t.region, tm.team_role
       FROM crm_team_members tm
       INNER JOIN crm_teams t ON t.id = tm.team_id
       WHERE tm.user_id = ?`,
      [userId],
    );
    const passwordExpired = this.computePasswordExpired(user, policy);
    const { password_hash: _ph, ...safeUser } = user;
    return {
      ...safeUser,
      id: Number(user.id),
      erp_company_id: user.erp_company_id !== null ? Number(user.erp_company_id) : null,
      password_expired: passwordExpired,
      must_change_password: Boolean(user.must_change_password),
      permissions: parseUserPermissions(user.role, user.permissions_json),
      teams,
    };
  }

  async getActivePasswordPolicy() {
    return getSecurityPolicy(this.db);
  }

  async changePassword(
    userId: number,
    currentPasswordRaw: string,
    newPasswordRaw: string,
    req?: Request,
  ) {
    const currentPassword = String(currentPasswordRaw || '');
    const newPassword = String(newPasswordRaw || '');
    if (!newPassword) {
      throw new BadRequestException('New password is required.');
    }

    const rows = await this.db.query<any[]>(
      `SELECT id, email, password_hash, auth_provider FROM crm_users WHERE id = ? LIMIT 1`,
      [userId],
    );
    const user = rows?.[0];
    if (!user) throw new UnauthorizedException('User not found.');

    if (user.password_hash) {
      if (!currentPassword) {
        throw new BadRequestException('Current password is required.');
      }
      const matches = await bcrypt.compare(currentPassword, user.password_hash);
      if (!matches) {
        throw new BadRequestException('Current password is incorrect.');
      }
    }

    const policy = await getSecurityPolicy(this.db);
    validatePasswordAgainstPolicy(newPassword, policy);
    await assertPasswordNotReused(
      this.db,
      userId,
      newPassword,
      user.password_hash,
      policy.password_history_count,
    );

    const newHash = await bcrypt.hash(newPassword, 10);
    await this.db.execute(
      `UPDATE crm_users
       SET password_hash = ?, password_changed_at = NOW(), must_change_password = 0,
           failed_login_attempts = 0, locked_until = NULL
       WHERE id = ?`,
      [newHash, userId],
    );
    await recordPasswordHistory(this.db, userId, newHash);

    const meta = extractRequestMeta(req);
    await logSecurityEvent(this.db, {
      eventType: 'AUTH_PASSWORD_CHANGED',
      severity: 'INFO',
      actorUserId: userId,
      actorEmail: user.email,
      targetType: 'USER',
      targetId: userId,
      targetLabel: user.email,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return { ok: true };
  }

  async updateSignature(userId: number, signatureHtml: string) {
    const clean = sanitizeRichHtml(signatureHtml);
    await this.db.execute(`UPDATE crm_users SET signature_html = ? WHERE id = ?`, [
      clean || null,
      userId,
    ]);
    return { ok: true };
  }

  getGoogleLoginUrl() {
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID', '');
    const clientSecret = this.config.get<string>('GOOGLE_CLIENT_SECRET', '');
    const redirectUri = this.config.get<string>(
      'GOOGLE_AUTH_REDIRECT_URI',
      'http://localhost:4200/api/auth/google/callback',
    );

    if (!clientId || !clientSecret) {
      return {
        configured: false,
        message: 'Google Sign-In is not configured in .env yet.',
      };
    }

    const oauth2 = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
    const jwtSecret = getRequiredJwtSecret(this.config);
    const statePayload = `login:${Date.now()}`;
    const sig = crypto.createHmac('sha256', jwtSecret).update(statePayload).digest('hex').slice(0, 16);

    const url = oauth2.generateAuthUrl({
      access_type: 'offline',
      prompt: 'select_account consent',
      scope: [
        'openid',
        'email',
        'profile',
        'https://www.googleapis.com/auth/gmail.readonly',
      ],
      state: `${statePayload}:${sig}`,
    });

    return { configured: true, url };
  }

  async handleGoogleCallback(
    code?: string,
    state?: string,
    error?: string,
    req?: Request,
  ): Promise<{ redirectUrl: string; token?: string }> {
    const frontendUrl = this.config.get<string>('FRONTEND_URL', 'http://localhost:5173');
    if (error || !code || !state) {
      return {
        redirectUrl: `${frontendUrl}/login?google_error=${encodeURIComponent(error || 'Google sign-in was cancelled.')}`,
      };
    }

    try {
      const parts = state.split(':');
      if (parts.length !== 3 || parts[0] !== 'login') throw new Error('Invalid OAuth state');
      const [, tsStr, sig] = parts;
      const ts = Number(tsStr);
      if (!ts || Date.now() - ts > 15 * 60 * 1000) {
        throw new Error('Login session expired. Please try again.');
      }

      const jwtSecret = getRequiredJwtSecret(this.config);
      const expectedSig = crypto
        .createHmac('sha256', jwtSecret)
        .update(`login:${tsStr}`)
        .digest('hex')
        .slice(0, 16);
      if (sig !== expectedSig) throw new Error('Invalid OAuth signature');

      const clientId = this.config.get<string>('GOOGLE_CLIENT_ID', '');
      const clientSecret = this.config.get<string>('GOOGLE_CLIENT_SECRET', '');
      const redirectUri = this.config.get<string>(
        'GOOGLE_AUTH_REDIRECT_URI',
        'http://localhost:4200/api/auth/google/callback',
      );
      const oauth2 = new google.auth.OAuth2(clientId, clientSecret, redirectUri);

      const { tokens } = await oauth2.getToken(code);
      oauth2.setCredentials(tokens);

      const oauthApi = google.oauth2({ version: 'v2', auth: oauth2 });
      const info = await oauthApi.userinfo.get();
      const email = String(info.data.email || '').trim().toLowerCase();
      if (!email || !info.data.verified_email) {
        throw new Error('Google account email is missing or not verified.');
      }

      const rows = await this.db.query<any[]>(
        `SELECT id, email, role, is_active FROM crm_users WHERE LOWER(email) = ? LIMIT 1`,
        [email],
      );
      const user = rows?.[0];
      if (!user || !user.is_active) {
        return {
          redirectUrl: `${frontendUrl}/login?google_error=${encodeURIComponent(
            `Your email (${email}) is not invited to Earthfoam CRM. Contact your Admin.`,
          )}`,
        };
      }

      await this.db.execute(`UPDATE crm_users SET last_login_at = NOW() WHERE id = ?`, [user.id]);

      const meta = extractRequestMeta(req);
      const policy = await getSecurityPolicy(this.db);
      await this.recordAndCheckDevice(Number(user.id), email, meta, policy.alert_new_device);
      await logSecurityEvent(this.db, {
        eventType: 'AUTH_GOOGLE_LOGIN',
        severity: 'INFO',
        actorUserId: Number(user.id),
        actorEmail: email,
        targetType: 'USER',
        targetId: user.id,
        targetLabel: email,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      // Auto-connect Gmail mailbox in the same consent so reps don't need a separate step
      const encKey = this.config.get<string>('MAIL_ENCRYPTION_KEY', '');
      if (encKey && (tokens.access_token || tokens.refresh_token)) {
        const encAccess = tokens.access_token ? encryptSecret(tokens.access_token, encKey) : null;
        const encRefresh = tokens.refresh_token ? encryptSecret(tokens.refresh_token, encKey) : null;
        const expiryDate = tokens.expiry_date ? new Date(tokens.expiry_date) : null;
        await this.db.execute(
          `INSERT INTO crm_mail_accounts
            (user_id, email, provider, encrypted_access_token, encrypted_refresh_token, token_expiry, is_active)
           VALUES (?, ?, 'GMAIL', ?, ?, ?, 1)
           ON DUPLICATE KEY UPDATE
             provider = 'GMAIL',
             encrypted_access_token = VALUES(encrypted_access_token),
             encrypted_refresh_token = COALESCE(VALUES(encrypted_refresh_token), encrypted_refresh_token),
             token_expiry = VALUES(token_expiry),
             is_active = 1`,
          [user.id, email, encAccess, encRefresh, expiryDate],
        );
      }

      const token = jwt.sign(
        { sub: Number(user.id), email: user.email, role: user.role },
        jwtSecret,
        { expiresIn: this.config.get<string>('JWT_EXPIRES_IN', '7d') as any },
      );

      return { redirectUrl: `${frontendUrl}/`, token };
    } catch (err: any) {
      return {
        redirectUrl: `${frontendUrl}/login?google_error=${encodeURIComponent(err?.message || 'Google sign-in failed.')}`,
      };
    }
  }
}
