import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { google } from 'googleapis';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import crypto from 'crypto';
import { DbService } from '../db/db.service';
import { decryptSecret, encryptSecret } from '../common/crypto.util';
import { getRequiredJwtSecret } from '../common/jwt.util';
import { CrmAuthUser, splitCsv } from '../common/visibility.util';

const INTERNAL_DOMAINS = new Set(['earthfoam.com', 'earthfoam.lk']);
const PUBLIC_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.uk',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'protonmail.com',
  'proton.me',
  'zoho.com',
  'yandex.com',
  'mail.com',
]);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isGmailQuotaError(err: any): boolean {
  const status = err?.code || err?.status || err?.response?.status;
  const msg = String(err?.message || '').toLowerCase();
  return (
    status === 429 ||
    msg.includes('quota exceeded') ||
    msg.includes('rate limit') ||
    msg.includes('user-rate limit')
  );
}

function isInternalAddress(addr?: string | null): boolean {
  const dom = String(addr || '').trim().toLowerCase().split('@')[1] || '';
  return INTERNAL_DOMAINS.has(dom);
}

function computeSharedThreadKey(
  companyId: number | null,
  rfcId: string,
  subject?: string | null,
  referencesRaw?: string | null,
  inReplyToRaw?: string | null,
): string {
  const rootRef = String(referencesRaw || '').trim().split(/\s+/)[0] || '';
  const inReplyTo = String(inReplyToRaw || '').trim().split(/\s+/)[0] || '';
  const normalizedSubject = String(subject || '')
    .replace(/^(?:\s*(?:re|fwd?|aw|sv|vs)\s*:\s*)+/i, '')
    .trim()
    .toLowerCase();

  return (
    rootRef ||
    inReplyTo ||
    rfcId ||
    (normalizedSubject ? `subj:${companyId || 0}:${normalizedSubject}` : '')
  ).slice(0, 250);
}

function extractEmailAddresses(raw?: string | null): string[] {
  if (!raw) return [];
  const matches = String(raw).match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || [];
  return Array.from(new Set(matches.map((m) => m.toLowerCase())));
}

function decodeBase64Url(data?: string | null): string {
  if (!data) return '';
  const b64 = data.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(b64, 'base64').toString('utf8');
}

function extractCleanSnippet(bodyText?: string | null, fallback?: string | null): string {
  const raw = String(bodyText || fallback || '').replace(/\r\n/g, '\n');
  const markers = [
    /\n\s*On\s+[^\n]{8,160}?\bwrote:\s*\n/i,
    /\n\s*-{3,}\s*Original Message\s*-{3,}\s*\n/i,
    /\n\s*From:\s*[^\n]+\n\s*(?:Sent|Date):\s*[^\n]+/i,
    /\n\s*>\s*[^\n]*/,
  ];
  let cut = -1;
  for (const re of markers) {
    const m = re.exec(raw);
    if (m && m.index > 0 && (cut === -1 || m.index < cut)) cut = m.index;
  }
  const clean = (cut > 0 ? raw.slice(0, cut) : raw).replace(/\s+/g, ' ').trim();
  return (clean || String(fallback || '')).slice(0, 480);
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractGmailBodyAndAttachments(payload: any): {
  bodyText: string;
  attachments: Array<{
    attachmentId: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
  }>;
} {
  let plain = '';
  let html = '';
  const attachments: Array<{
    attachmentId: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
  }> = [];

  const walk = (part: any) => {
    if (!part) return;
    if (part.filename && part.body?.attachmentId) {
      attachments.push({
        attachmentId: String(part.body.attachmentId),
        filename: String(part.filename).slice(0, 255),
        mimeType: String(part.mimeType || 'application/octet-stream').slice(0, 120),
        sizeBytes: Number(part.body?.size || 0),
      });
    }
    if (part.mimeType === 'text/plain' && part.body?.data && !plain) {
      plain = decodeBase64Url(part.body.data);
    } else if (part.mimeType === 'text/html' && part.body?.data && !html) {
      html = decodeBase64Url(part.body.data);
    }
    if (Array.isArray(part.parts)) {
      for (const child of part.parts) walk(child);
    }
  };

  walk(payload);
  const text = (plain || (html ? stripHtmlTags(html) : '')).trim().slice(0, 50000);
  return { bodyText: text, attachments };
}

@Injectable()
export class MailSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MailSyncService.name);
  private readonly inFlightAccounts = new Set<number>();
  private syncTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DbService,
    private readonly config: ConfigService,
  ) {}

  private async isThreadPrivate(companyId: number, threadKey: string): Promise<number> {
    if (!companyId || !threadKey) return 0;
    const rows = await this.db.query<any[]>(
      `SELECT 1 FROM crm_emails WHERE company_id = ? AND thread_key = ? AND is_private = 1 LIMIT 1`,
      [companyId, threadKey],
    );
    return rows?.[0] ? 1 : 0;
  }

  onModuleInit() {
    this.syncTimer = setInterval(() => {
      this.syncAllActiveAccounts().catch((err) =>
        this.logger.warn(`Background mail sync error: ${err?.message || err}`),
      );
    }, 300_000);
  }

  onModuleDestroy() {
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
  }

  private async uploadBufferToS3(
    s3Key: string,
    body: Buffer,
    mimeType: string,
  ): Promise<string | null> {
    if (!body || body.length === 0 || body.length > 20 * 1024 * 1024) return null;
    const bucket = this.config.get<string>('AWS_S3_BUCKET', '');
    const region = this.config.get<string>('AWS_REGION', 'ap-southeast-1');
    const accessKey = this.config.get<string>('AWS_ACCESS_KEY_ID', '');
    const secretKey = this.config.get<string>('AWS_SECRET_ACCESS_KEY', '');
    if (!bucket || !accessKey || !secretKey) return null;

    const awsEncode = (str: string) =>
      encodeURIComponent(str).replace(
        /[!'()*]/g,
        (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
      );
    const hmac = (key: Buffer | string, msg: string) =>
      crypto.createHmac('sha256', key).update(msg).digest();

    try {
      const cleanKey = s3Key.replace(/^\/+/, '');
      const encodedKey = cleanKey.split('/').map(awsEncode).join('/');
      const canonicalUri = `/${encodedKey}`;
      const host = `${bucket}.s3.${region}.amazonaws.com`;
      const now = new Date();
      const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
      const dateStamp = amzDate.slice(0, 8);
      const payloadHash = crypto.createHash('sha256').update(body).digest('hex');
      const contentType = mimeType || 'application/octet-stream';

      const canonicalHeaders =
        `content-type:${contentType}\n` +
        `host:${host}\n` +
        `x-amz-content-sha256:${payloadHash}\n` +
        `x-amz-date:${amzDate}\n`;
      const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

      const canonicalRequest = [
        'PUT',
        canonicalUri,
        '',
        canonicalHeaders,
        signedHeaders,
        payloadHash,
      ].join('\n');

      const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
      const stringToSign = [
        'AWS4-HMAC-SHA256',
        amzDate,
        credentialScope,
        crypto.createHash('sha256').update(canonicalRequest).digest('hex'),
      ].join('\n');

      const kDate = hmac(`AWS4${secretKey}`, dateStamp);
      const kRegion = hmac(kDate, region);
      const kService = hmac(kRegion, 's3');
      const kSigning = hmac(kService, 'aws4_request');
      const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

      const authorization =
        `AWS4-HMAC-SHA256 Credential=${accessKey}/${credentialScope}, ` +
        `SignedHeaders=${signedHeaders}, Signature=${signature}`;

      const resp = await fetch(`https://${host}${canonicalUri}`, {
        method: 'PUT',
        headers: {
          'Content-Type': contentType,
          'x-amz-content-sha256': payloadHash,
          'x-amz-date': amzDate,
          Authorization: authorization,
        },
        body: new Uint8Array(body),
      });
      if (!resp.ok) {
        this.logger.warn(`S3 PUT failed (${resp.status}) for ${cleanKey}`);
        return null;
      }
      return cleanKey;
    } catch (err: any) {
      this.logger.warn(`S3 upload error for ${s3Key}: ${err?.message || err}`);
      return null;
    }
  }

  private async withGmailRetry<T>(fn: () => Promise<T>, label: string): Promise<T> {
    const delays = [4000, 12000, 25000];
    for (let attempt = 0; ; attempt++) {
      try {
        return await fn();
      } catch (err: any) {
        if (!isGmailQuotaError(err) || attempt >= delays.length) {
          throw err;
        }
        const waitMs = delays[attempt];
        this.logger.warn(`Gmail quota hit during ${label}; backing off ${waitMs}ms (retry ${attempt + 1}/${delays.length})`);
        await sleep(waitMs);
      }
    }
  }

  private async syncAllActiveAccounts() {
    const accounts = await this.db.query<any[]>(
      `SELECT id FROM crm_mail_accounts
       WHERE is_active = 1
         AND (
           (provider = 'GMAIL' AND (encrypted_access_token IS NOT NULL OR encrypted_refresh_token IS NOT NULL))
           OR (provider = 'IMAP' AND encrypted_imap_password IS NOT NULL)
         )`,
    );
    for (const acc of accounts) {
      await this.syncAccountById(Number(acc.id)).catch((err) =>
        this.logger.warn(`Scheduled sync failed for account #${acc.id}: ${err?.message || err}`),
      );
    }
  }

  getMyAccounts(userId: number) {
    return this.db.query(
      `SELECT id, user_id, email, provider, imap_host, imap_port, sync_cursor, is_active, last_synced_at, created_at
       FROM crm_mail_accounts
       WHERE user_id = ? AND is_active = 1
       ORDER BY id DESC`,
      [userId],
    );
  }

  async connectImap(
    user: CrmAuthUser,
    body: { email?: string; imap_host?: string; imap_port?: number; password: string },
  ) {
    const email = String(body?.email || user.email).trim().toLowerCase();
    const host = String(body?.imap_host || 'mail.earthfoam.lk').trim();
    const port = Number(body?.imap_port || 993);
    const password = String(body?.password || '');
    if (!email || !host || !password) {
      throw new BadRequestException('Email, IMAP host, and password are required.');
    }

    const key = this.config.get<string>('MAIL_ENCRYPTION_KEY', '');
    const encrypted = encryptSecret(password, key);

    await this.db.execute(
      `INSERT INTO crm_mail_accounts
        (user_id, email, provider, imap_host, imap_port, encrypted_imap_password, is_active)
       VALUES (?, ?, 'IMAP', ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         provider = 'IMAP',
         imap_host = VALUES(imap_host),
         imap_port = VALUES(imap_port),
         encrypted_imap_password = VALUES(encrypted_imap_password),
         is_active = 1`,
      [user.id, email, host, port, encrypted],
    );

    return this.getMyAccounts(user.id);
  }

  getGmailConnectUrl(user: CrmAuthUser) {
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID', '');
    const clientSecret = this.config.get<string>('GOOGLE_CLIENT_SECRET', '');
    const redirectUri = this.config.get<string>('GOOGLE_REDIRECT_URI', '');

    if (!clientId || !clientSecret || !redirectUri) {
      return {
        configured: false,
        message:
          'Google OAuth is not configured in .env yet (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI).',
      };
    }

    const oauth2 = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
    const jwtSecret = getRequiredJwtSecret(this.config);
    const statePayload = `${user.id}:${Date.now()}`;
    const sig = crypto.createHmac('sha256', jwtSecret).update(statePayload).digest('hex').slice(0, 16);
    const url = oauth2.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: ['https://www.googleapis.com/auth/gmail.readonly'],
      state: `${statePayload}:${sig}`,
    });
    return { configured: true, url };
  }

  async handleGmailCallback(code?: string, state?: string, error?: string): Promise<string> {
    const frontendUrl = this.config.get<string>('FRONTEND_URL', 'http://localhost:5173');
    if (error || !code || !state) {
      return `${frontendUrl}/settings?gmail=error&msg=${encodeURIComponent(error || 'Missing OAuth code')}`;
    }

    try {
      const parts = state.split(':');
      if (parts.length !== 3) throw new Error('Invalid OAuth state');
      const [userIdStr, tsStr, sig] = parts;
      const userId = Number(userIdStr);
      const ts = Number(tsStr);
      if (!userId || !ts || Date.now() - ts > 15 * 60 * 1000) {
        throw new Error('OAuth state expired');
      }

      const jwtSecret = getRequiredJwtSecret(this.config);
      const expectedSig = crypto
        .createHmac('sha256', jwtSecret)
        .update(`${userIdStr}:${tsStr}`)
        .digest('hex')
        .slice(0, 16);
      if (sig !== expectedSig) throw new Error('Invalid OAuth signature');

      const clientId = this.config.get<string>('GOOGLE_CLIENT_ID', '');
      const clientSecret = this.config.get<string>('GOOGLE_CLIENT_SECRET', '');
      const redirectUri = this.config.get<string>('GOOGLE_REDIRECT_URI', '');
      const oauth2 = new google.auth.OAuth2(clientId, clientSecret, redirectUri);

      const { tokens } = await oauth2.getToken(code);
      oauth2.setCredentials(tokens);

      const gmail = google.gmail({ version: 'v1', auth: oauth2 });
      const profile = await gmail.users.getProfile({ userId: 'me' });
      const emailAddress = String(profile.data.emailAddress || '').trim().toLowerCase();
      if (!emailAddress) throw new Error('Could not read Gmail profile email');

      const encKey = this.config.get<string>('MAIL_ENCRYPTION_KEY', '');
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
        [userId, emailAddress, encAccess, encRefresh, expiryDate],
      );

      const rows = await this.db.query<any[]>(
        `SELECT id FROM crm_mail_accounts WHERE user_id = ? AND email = ? LIMIT 1`,
        [userId, emailAddress],
      );
      if (rows?.[0]?.id) {
        void this.syncAccountById(Number(rows[0].id)).catch((err) =>
          this.logger.warn(`Initial Gmail sync failed for ${emailAddress}: ${err?.message || err}`),
        );
      }

      return `${frontendUrl}/settings?gmail=connected&email=${encodeURIComponent(emailAddress)}`;
    } catch (err: any) {
      this.logger.warn(`Gmail OAuth callback error: ${err?.message || err}`);
      return `${frontendUrl}/settings?gmail=error&msg=${encodeURIComponent(err?.message || 'OAuth failed')}`;
    }
  }

  async disconnect(userId: number, accountId: number) {
    await this.db.execute(
      `UPDATE crm_mail_accounts SET is_active = 0 WHERE id = ? AND user_id = ?`,
      [accountId, userId],
    );
    return { ok: true };
  }

  async getTeamSyncStatus(user: CrmAuthUser) {
    const clauses: string[] = ['u.is_active = 1', 'ma.is_active = 1'];
    const params: any[] = [];

    if (user.role === 'DIVISION_ADMIN') {
      clauses.push('u.erp_company_id = ?');
      params.push(Number(user.erp_company_id ?? 3));
    } else if (user.role === 'MANAGER') {
      const teamIds = (user.teamIds || []).map(Number).filter((n) => Number.isFinite(n) && n > 0);
      if (teamIds.length > 0) {
        const ph = teamIds.map(() => '?').join(',');
        clauses.push(
          `(u.id = ? OR EXISTS (SELECT 1 FROM crm_team_members tm WHERE tm.user_id = u.id AND tm.team_id IN (${ph})))`,
        );
        params.push(user.id, ...teamIds);
      } else {
        clauses.push('u.id = ?');
        params.push(user.id);
      }
    }

    return this.db.query<any[]>(
      `SELECT
         ma.id,
         ma.user_id,
         u.full_name,
         u.email AS user_email,
         u.role,
         ma.provider,
         ma.email AS mailbox_email,
         ma.last_synced_at,
         ((ma.encrypted_access_token IS NOT NULL AND ma.encrypted_access_token <> '') OR
          (ma.encrypted_imap_password IS NOT NULL AND ma.encrypted_imap_password <> '')) AS has_credentials,
         (SELECT COUNT(*) FROM crm_emails e WHERE e.mail_account_id = ma.id) AS synced_count
       FROM crm_mail_accounts ma
       INNER JOIN crm_users u ON u.id = ma.user_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY u.full_name ASC, ma.id ASC`,
      params,
    );
  }

  private async buildMatchingIndex() {
    const contacts = await this.db.query<any[]>(
      `SELECT id, company_id, LOWER(TRIM(email)) AS email FROM crm_contacts WHERE deleted_at IS NULL AND email IS NOT NULL`,
    );
    const companies = await this.db.query<any[]>(
      `SELECT id, email_domains FROM crm_companies WHERE deleted_at IS NULL AND email_domains IS NOT NULL`,
    );

    const byEmail = new Map<string, { companyId: number | null; contactId: number }>();
    for (const c of contacts) {
      if (c.email && !isInternalAddress(c.email)) {
        byEmail.set(c.email, {
          companyId: c.company_id ? Number(c.company_id) : null,
          contactId: Number(c.id),
        });
      }
    }

    const byDomain = new Map<string, number>();
    for (const comp of companies) {
      for (const dom of splitCsv(comp.email_domains)) {
        const clean = dom.toLowerCase();
        if (clean && !INTERNAL_DOMAINS.has(clean) && !PUBLIC_EMAIL_DOMAINS.has(clean)) {
          byDomain.set(clean, Number(comp.id));
        }
      }
    }

    for (const c of contacts) {
      if (!c.email || !c.company_id) continue;
      const dom = String(c.email).split('@')[1]?.toLowerCase() || '';
      if (dom && !INTERNAL_DOMAINS.has(dom) && !PUBLIC_EMAIL_DOMAINS.has(dom) && !byDomain.has(dom)) {
        byDomain.set(dom, Number(c.company_id));
      }
    }

    const searchSet = new Set<string>(byDomain.keys());
    for (const email of byEmail.keys()) {
      const dom = email.split('@')[1] || '';
      if (!dom || !byDomain.has(dom)) {
        searchSet.add(email);
      }
    }

    return { byEmail, byDomain, searchTerms: Array.from(searchSet) };
  }

  async syncNow(user: CrmAuthUser, accountId: number) {
    const rows = await this.db.query<any[]>(
      `SELECT * FROM crm_mail_accounts WHERE id = ? AND user_id = ? AND is_active = 1 LIMIT 1`,
      [accountId, user.id],
    );
    const account = rows?.[0];
    if (!account) throw new NotFoundException('Mail account not found.');
    return this.syncAccount(account);
  }

  private async syncAccountById(accountId: number) {
    const rows = await this.db.query<any[]>(
      `SELECT * FROM crm_mail_accounts WHERE id = ? AND is_active = 1 LIMIT 1`,
      [accountId],
    );
    if (!rows?.[0]) return { status: 'not_found', checked: 0, inserted: 0 };
    return this.syncAccount(rows[0]);
  }

  private async syncAccount(account: any) {
    const accountId = Number(account.id);
    if (this.inFlightAccounts.has(accountId)) {
      return { status: 'already_running', checked: 0, inserted: 0 };
    }

    this.inFlightAccounts.add(accountId);
    try {
      if (account.provider === 'IMAP') {
        return await this.syncImapAccount(account);
      }
      if (account.provider === 'GMAIL') {
        return await this.syncGmailAccount(account);
      }
      return { status: 'unsupported', checked: 0, inserted: 0 };
    } finally {
      this.inFlightAccounts.delete(accountId);
    }
  }

  private async syncGmailAccount(account: any) {
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID', '');
    const clientSecret = this.config.get<string>('GOOGLE_CLIENT_SECRET', '');
    const redirectUri = this.config.get<string>('GOOGLE_REDIRECT_URI', '');
    const encKey = this.config.get<string>('MAIL_ENCRYPTION_KEY', '');

    if (!clientId || !clientSecret) {
      throw new BadRequestException('Google OAuth credentials are not configured.');
    }
    if (!account.encrypted_access_token && !account.encrypted_refresh_token) {
      throw new BadRequestException('Gmail OAuth token missing. Please reconnect Gmail.');
    }

    const oauth2 = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
    oauth2.setCredentials({
      access_token: account.encrypted_access_token
        ? decryptSecret(account.encrypted_access_token, encKey)
        : undefined,
      refresh_token: account.encrypted_refresh_token
        ? decryptSecret(account.encrypted_refresh_token, encKey)
        : undefined,
      expiry_date: account.token_expiry ? new Date(account.token_expiry).getTime() : undefined,
    });

    oauth2.on('tokens', (tokens) => {
      if (tokens.access_token) {
        const encAccess = encryptSecret(tokens.access_token, encKey);
        const expiry = tokens.expiry_date ? new Date(tokens.expiry_date) : null;
        void this.db.execute(
          `UPDATE crm_mail_accounts SET encrypted_access_token = ?, token_expiry = ? WHERE id = ?`,
          [encAccess, expiry, account.id],
        );
      }
    });

    const gmail = google.gmail({ version: 'v1', auth: oauth2 });
    const { byEmail, byDomain, searchTerms } = await this.buildMatchingIndex();
    const profile = await this.withGmailRetry(
      () => gmail.users.getProfile({ userId: 'me' }),
      `${account.email}:getProfile`,
    );
    const latestHistoryId = profile.data.historyId ? String(profile.data.historyId) : null;

    const messageIds = new Set<string>();
    let usedHistory = false;
    let quotaAborted = false;

    if (account.sync_cursor) {
      try {
        let pageToken: string | undefined;
        do {
          const hist = await this.withGmailRetry(
            () =>
              gmail.users.history.list({
                userId: 'me',
                startHistoryId: String(account.sync_cursor),
                historyTypes: ['messageAdded'],
                pageToken,
              }),
            `${account.email}:history.list`,
          );
          for (const h of hist.data.history || []) {
            for (const added of h.messagesAdded || []) {
              if (added.message?.id) messageIds.add(added.message.id);
            }
          }
          pageToken = hist.data.nextPageToken || undefined;
          if (pageToken) await sleep(150);
        } while (pageToken);
        usedHistory = true;
      } catch (err: any) {
        if (isGmailQuotaError(err)) throw err;
        // 404 means historyId is too old — fall back to customer-targeted backfill
        this.logger.warn(`Gmail history fallback for ${account.email}: ${err?.message || err}`);
      }
    }

    if (!usedHistory) {
      if (searchTerms.length > 0) {
        const chunkSize = 20;
        for (let i = 0; i < searchTerms.length; i += chunkSize) {
          const chunk = searchTerms.slice(i, i + chunkSize);
          const q = `newer_than:180d (${chunk.join(' OR ')})`;
          let pageToken: string | undefined;
          try {
            for (let page = 0; page < 2; page++) {
              const listRes = await this.withGmailRetry(
                () =>
                  gmail.users.messages.list({
                    userId: 'me',
                    q,
                    maxResults: 100,
                    pageToken,
                  }),
                `${account.email}:messages.list`,
              );
              for (const m of listRes.data.messages || []) {
                if (m.id) messageIds.add(m.id);
              }
              pageToken = listRes.data.nextPageToken || undefined;
              await sleep(150);
              if (!pageToken) break;
            }
          } catch (err: any) {
            if (isGmailQuotaError(err)) {
              quotaAborted = true;
              break;
            }
            throw err;
          }
        }
      } else {
        const listRes = await this.withGmailRetry(
          () =>
            gmail.users.messages.list({
              userId: 'me',
              q: 'newer_than:90d',
              maxResults: 100,
            }),
          `${account.email}:messages.list-fallback`,
        );
        for (const m of listRes.data.messages || []) {
          if (m.id) messageIds.add(m.id);
        }
      }
    }

    const accountEmail = String(account.email || '').toLowerCase();
    let checked = 0;
    let inserted = 0;

    for (const msgId of messageIds) {
      checked++;
      let msgRes: any;
      try {
        await sleep(150);
        msgRes = await this.withGmailRetry(
          () => gmail.users.messages.get({ userId: 'me', id: msgId, format: 'full' }),
          `${account.email}:messages.get`,
        );
      } catch (err: any) {
        if (isGmailQuotaError(err)) {
          quotaAborted = true;
          this.logger.warn(`Gmail sync paused due to quota for ${account.email} after ${checked} checked, ${inserted} inserted`);
          break;
        }
        this.logger.warn(`Gmail message fetch skipped (${msgId}): ${err?.message || err}`);
        continue;
      }

      try {
        const msg = msgRes.data;
        const headers = msg.payload?.headers || [];
        const getHeader = (name: string) =>
          headers.find((h: any) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';

        const fromRaw = getHeader('From');
        const toRaw = getHeader('To');
        const ccRaw = getHeader('Cc');
        const subject = getHeader('Subject') || '(no subject)';
        const dateRaw = getHeader('Date');
        const rfcId = getHeader('Message-ID') || `gmail-${msg.id}`;
        const refsRaw = getHeader('References');
        const inReplyToRaw = getHeader('In-Reply-To');

        const fromAddrs = extractEmailAddresses(fromRaw);
        const fromAddr = fromAddrs[0] || accountEmail;
        const toAddrs = extractEmailAddresses(toRaw);
        const ccAddrs = extractEmailAddresses(ccRaw);

        const direction = fromAddr === accountEmail ? 'OUTBOUND' : 'INBOUND';
        const externalCandidates = [...fromAddrs, ...toAddrs, ...ccAddrs].filter((addr) => {
          if (addr === accountEmail) return false;
          const dom = addr.split('@')[1] || '';
          return !INTERNAL_DOMAINS.has(dom);
        });

        let match: { companyId: number | null; contactId: number | null } | null = null;
        for (const addr of externalCandidates) {
          if (byEmail.has(addr)) {
            match = byEmail.get(addr)!;
            break;
          }
          const dom = addr.split('@')[1];
          if (dom && byDomain.has(dom)) {
            match = { companyId: byDomain.get(dom)!, contactId: null };
            break;
          }
        }
        if (!match) continue;

        const { bodyText, attachments } = extractGmailBodyAndAttachments(msg.payload);
        const sentAt = dateRaw ? new Date(dateRaw) : msg.internalDate ? new Date(Number(msg.internalDate)) : new Date();
        const snippet = extractCleanSnippet(bodyText, msg.snippet || subject);

        const sharedThreadKey = computeSharedThreadKey(
          match.companyId,
          rfcId,
          subject,
          refsRaw,
          inReplyToRaw,
        );
        const isPrivate = await this.isThreadPrivate(match.companyId, sharedThreadKey);

        const res: any = await this.db.execute(
          `INSERT IGNORE INTO crm_emails
            (rfc_message_id, thread_key, company_id, contact_id, mail_account_id, direction,
             from_email, to_emails, cc_emails, subject, snippet, body_text, has_attachments, is_private, sent_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            rfcId.slice(0, 480),
            sharedThreadKey,
            match.companyId,
            match.contactId,
            account.id,
            direction,
            fromAddr,
            toAddrs.join(', ') || null,
            ccAddrs.join(', ') || null,
            subject.slice(0, 480),
            snippet,
            bodyText || null,
            attachments.length > 0 ? 1 : 0,
            isPrivate,
            Number.isNaN(sentAt.getTime()) ? new Date() : sentAt,
          ],
        );

        if (res.affectedRows > 0) {
          inserted++;
          const emailId = Number(res.insertId);
          for (const att of attachments) {
            let s3Key: string | null = null;
            let sizeBytes = att.sizeBytes;
            try {
              if (att.attachmentId && att.sizeBytes <= 20 * 1024 * 1024) {
                await sleep(100);
                const attRes = await this.withGmailRetry(
                  () =>
                    gmail.users.messages.attachments.get({
                      userId: 'me',
                      messageId: msgId,
                      id: att.attachmentId,
                    }),
                  `${account.email}:attachments.get`,
                );
                const rawData = attRes.data?.data;
                if (rawData) {
                  const buf = Buffer.from(
                    rawData.replace(/-/g, '+').replace(/_/g, '/'),
                    'base64',
                  );
                  sizeBytes = buf.length;
                  const safeName = att.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
                  s3Key = await this.uploadBufferToS3(
                    `crm-attachments/${emailId}/${Date.now()}-${safeName}`,
                    buf,
                    att.mimeType,
                  );
                }
              }
            } catch (err: any) {
              this.logger.warn(`Gmail attachment fetch failed (${att.filename}): ${err?.message}`);
            }
            await this.db.execute(
              `INSERT INTO crm_email_attachments (email_id, filename, mime_type, size_bytes, s3_key)
               VALUES (?, ?, ?, ?, ?)`,
              [emailId, att.filename, att.mimeType, sizeBytes, s3Key],
            );
          }
        }
      } catch (err: any) {
        this.logger.warn(`Gmail message processing skipped (${msgId}): ${err?.message || err}`);
      }
    }

    if (!quotaAborted) {
      await this.db.execute(
        `UPDATE crm_mail_accounts SET sync_cursor = ?, last_synced_at = NOW() WHERE id = ?`,
        [latestHistoryId || account.sync_cursor || null, account.id],
      );
    } else if (inserted > 0) {
      await this.db.execute(
        `UPDATE crm_mail_accounts SET last_synced_at = NOW() WHERE id = ?`,
        [account.id],
      );
    }

    this.logger.log(
      `Gmail sync complete for ${account.email}: checked=${checked}, inserted=${inserted}, quotaAborted=${quotaAborted}`,
    );

    return { status: quotaAborted ? 'partial_quota' : 'ok', checked, inserted };
  }

  private async syncImapAccount(account: any) {
    const encKey = this.config.get<string>('MAIL_ENCRYPTION_KEY', '');
    const password = decryptSecret(account.encrypted_imap_password, encKey);
    const { byEmail, byDomain } = await this.buildMatchingIndex();

    const client = new ImapFlow({
      host: account.imap_host,
      port: Number(account.imap_port || 993),
      secure: true,
      auth: { user: account.email, pass: password },
      logger: false,
    });

    let checked = 0;
    let inserted = 0;
    let maxUid = Number(account.sync_cursor || 0);

    try {
      await client.connect();
      for (const box of ['INBOX', 'Sent']) {
        try {
          const lock = await client.getMailboxLock(box);
          try {
            const startUid = maxUid > 0 ? `${maxUid + 1}:*` : '1:*';
            for await (const msg of client.fetch(startUid, { uid: true, envelope: true, source: true })) {
              checked++;
              if (msg.uid > maxUid) maxUid = msg.uid;
              const env = msg.envelope;
              const rfcId = env?.messageId || `imap-${account.id}-${box}-${msg.uid}`;
              const fromAddr = String(env?.from?.[0]?.address || '').toLowerCase();
              const toAddrs = (env?.to || []).map((a: any) => String(a.address || '').toLowerCase()).filter(Boolean);
              const ccAddrs = (env?.cc || []).map((a: any) => String(a.address || '').toLowerCase()).filter(Boolean);

              const allParticipants = [fromAddr, ...toAddrs, ...ccAddrs].filter(Boolean);
              if (allParticipants.length > 0 && allParticipants.every((a) => isInternalAddress(a))) {
                continue;
              }
              const candidates = (box === 'Sent' ? [...toAddrs, ...ccAddrs] : [fromAddr]).filter(
                (addr) => addr && !isInternalAddress(addr),
              );
              let match: { companyId: number | null; contactId: number | null } | null = null;
              for (const addr of candidates) {
                if (byEmail.has(addr)) {
                  match = byEmail.get(addr)!;
                  break;
                }
                const dom = addr.split('@')[1];
                if (dom && byDomain.has(dom)) {
                  match = { companyId: byDomain.get(dom)!, contactId: null };
                  break;
                }
              }
              if (!match) continue;

              let bodyText = '';
              let rootReference: string | null = null;
              let imapAttachments: Array<{ filename: string; mimeType: string; content: Buffer }> = [];
              if (msg.source) {
                try {
                  const parsed = await simpleParser(msg.source);
                  bodyText = (parsed.text || (parsed.html ? stripHtmlTags(String(parsed.html)) : '')).trim().slice(0, 50000);
                  if (Array.isArray(parsed.references) && parsed.references[0]) {
                    rootReference = String(parsed.references[0]);
                  } else if (typeof parsed.references === 'string' && parsed.references.trim()) {
                    rootReference = parsed.references.trim().split(/\s+/)[0];
                  }
                  imapAttachments = (parsed.attachments || [])
                    .filter((a) => Buffer.isBuffer(a.content) && a.content.length > 0)
                    .map((a) => ({
                      filename: String(a.filename || 'attachment').slice(0, 255),
                      mimeType: String(a.contentType || 'application/octet-stream').slice(0, 120),
                      content: a.content,
                    }));
                } catch {
                  // fallback to envelope-only metadata if MIME parsing fails
                }
              }

              const imapThreadKey = computeSharedThreadKey(
                match.companyId,
                rfcId,
                env?.subject || '',
                rootReference,
                env?.inReplyTo,
              );
              const isPrivate = await this.isThreadPrivate(match.companyId, imapThreadKey);
              const snippet = extractCleanSnippet(bodyText, env?.subject || '');

              const res: any = await this.db.execute(
                `INSERT IGNORE INTO crm_emails
                  (rfc_message_id, thread_key, company_id, contact_id, mail_account_id, direction,
                   from_email, to_emails, cc_emails, subject, snippet, body_text, has_attachments, is_private, sent_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                  rfcId,
                  imapThreadKey,
                  match.companyId,
                  match.contactId,
                  account.id,
                  box === 'Sent' ? 'OUTBOUND' : 'INBOUND',
                  fromAddr,
                  toAddrs.join(', '),
                  ccAddrs.length > 0 ? ccAddrs.join(', ') : null,
                  env?.subject || '(no subject)',
                  snippet,
                  bodyText || null,
                  imapAttachments.length > 0 ? 1 : 0,
                  isPrivate,
                  env?.date ? new Date(env.date) : new Date(),
                ],
              );
              if (res.affectedRows > 0) {
                inserted++;
                const emailId = Number(res.insertId);
                for (const att of imapAttachments) {
                  const safeName = att.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
                  const s3Key = await this.uploadBufferToS3(
                    `crm-attachments/${emailId}/${Date.now()}-${safeName}`,
                    att.content,
                    att.mimeType,
                  );
                  await this.db.execute(
                    `INSERT INTO crm_email_attachments (email_id, filename, mime_type, size_bytes, s3_key)
                     VALUES (?, ?, ?, ?, ?)`,
                    [emailId, att.filename, att.mimeType, att.content.length, s3Key],
                  );
                }
              }
            }
          } finally {
            lock.release();
          }
        } catch {
          // Sent folder name varies across IMAP servers; skip missing box
        }
      }

      await this.db.execute(
        `UPDATE crm_mail_accounts SET sync_cursor = ?, last_synced_at = NOW() WHERE id = ?`,
        [String(maxUid), account.id],
      );
      return { status: 'ok', checked, inserted };
    } catch (err: any) {
      const detail = err?.responseText || err?.message || 'Unknown IMAP error';
      this.logger.warn(`IMAP sync failed for ${account.email}: ${detail}`);
      throw new BadRequestException(`IMAP connection failed: ${detail}`);
    } finally {
      await client.logout().catch(() => {});
    }
  }
}
