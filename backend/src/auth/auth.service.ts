import { BadRequestException, Injectable, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { google } from 'googleapis';
import jwt from 'jsonwebtoken';
import { encryptSecret } from '../common/crypto.util';
import { sanitizeRichHtml } from '../common/html.util';
import { getRequiredJwtSecret } from '../common/jwt.util';
import { parseUserPermissions } from '../common/visibility.util';
import { DbService } from '../db/db.service';

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(
    private readonly db: DbService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    getRequiredJwtSecret(this.config);
  }

  async login(emailRaw: string, passwordRaw: string) {
    const email = String(emailRaw || '').trim().toLowerCase();
    const password = String(passwordRaw || '');
    if (!email || !password) {
      throw new BadRequestException('Email and password are required.');
    }

    const rows = await this.db.query<any[]>(
      `SELECT id, email, full_name, role, erp_company_id, erp_user_id, auth_provider, password_hash,
              managed_regions, managed_countries, permissions_json, signature_html, is_active
       FROM crm_users WHERE LOWER(email) = ? LIMIT 1`,
      [email],
    );
    const user = rows?.[0];
    if (!user || !user.is_active) {
      throw new UnauthorizedException('Invalid credentials or inactive account.');
    }
    if (!user.password_hash) {
      throw new UnauthorizedException('This account uses Google Sign-In.');
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      throw new UnauthorizedException('Invalid credentials.');
    }

    await this.db.execute(`UPDATE crm_users SET last_login_at = NOW() WHERE id = ?`, [user.id]);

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

    return {
      token,
      user: {
        id: Number(user.id),
        email: user.email,
        full_name: user.full_name,
        role: user.role,
        erp_company_id: user.erp_company_id !== null ? Number(user.erp_company_id) : null,
        erp_user_id: user.erp_user_id !== null ? Number(user.erp_user_id) : null,
        managed_regions: user.managed_regions,
        managed_countries: user.managed_countries,
        permissions: parseUserPermissions(user.role, user.permissions_json),
        signature_html: user.signature_html,
        teams,
      },
    };
  }

  async getProfile(userId: number) {
    const rows = await this.db.query<any[]>(
      `SELECT id, email, full_name, role, erp_company_id, erp_user_id, auth_provider,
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
    return {
      ...user,
      id: Number(user.id),
      erp_company_id: user.erp_company_id !== null ? Number(user.erp_company_id) : null,
      permissions: parseUserPermissions(user.role, user.permissions_json),
      teams,
    };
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

  async handleGoogleCallback(code?: string, state?: string, error?: string): Promise<string> {
    const frontendUrl = this.config.get<string>('FRONTEND_URL', 'http://localhost:5173');
    if (error || !code || !state) {
      return `${frontendUrl}/login?google_error=${encodeURIComponent(error || 'Google sign-in was cancelled.')}`;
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
        return `${frontendUrl}/login?google_error=${encodeURIComponent(
          `Your email (${email}) is not invited to Earthfoam CRM. Contact your Admin.`,
        )}`;
      }

      await this.db.execute(`UPDATE crm_users SET last_login_at = NOW() WHERE id = ?`, [user.id]);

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

      return `${frontendUrl}/login#google_token=${token}`;
    } catch (err: any) {
      return `${frontendUrl}/login?google_error=${encodeURIComponent(err?.message || 'Google sign-in failed.')}`;
    }
  }
}
