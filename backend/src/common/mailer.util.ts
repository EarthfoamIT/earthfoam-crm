import { ConfigService } from '@nestjs/config';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { SecurityPolicy } from './security.util';

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%&*?';
const ALL_CHARS = UPPER + LOWER + DIGITS + SYMBOLS;

function pickRandomChar(alphabet: string): string {
  return alphabet[crypto.randomInt(0, alphabet.length)];
}

export function generatePolicyCompliantTempPassword(policy: SecurityPolicy): string {
  const targetLen = Math.max(12, Number(policy?.min_length || 10));
  const chars: string[] = [
    pickRandomChar(UPPER),
    pickRandomChar(LOWER),
    pickRandomChar(DIGITS),
    pickRandomChar(SYMBOLS),
  ];
  while (chars.length < targetLen) {
    chars.push(pickRandomChar(ALL_CHARS));
  }
  // Fisher-Yates shuffle using crypto.randomInt
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendSystemEmail(
  config: ConfigService,
  opts: { to: string; subject: string; html: string; text: string },
): Promise<{ sent: boolean; error?: string }> {
  const host = config.get<string>('SMTP_HOST', '').trim();
  const port = Number(config.get<string>('SMTP_PORT', '465')) || 465;
  const secureRaw = config.get<string>('SMTP_SECURE', port === 465 ? 'true' : 'false');
  const secure = String(secureRaw).toLowerCase() === 'true';
  const user = config.get<string>('SMTP_USER', '').trim();
  const pass = config.get<string>('SMTP_PASS', '').trim();
  const from = config.get<string>('SMTP_FROM', '"Earthfoam CRM" <noreply@earthfoam.lk>').trim();

  if (!host || !user || !pass) {
    return { sent: false, error: 'SMTP is not configured on the server.' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });
    await transporter.sendMail({
      from,
      to: opts.to,
      subject: opts.subject,
      text: opts.text,
      html: opts.html,
    });
    return { sent: true };
  } catch (err: any) {
    return { sent: false, error: err?.message || 'Failed to send email via SMTP.' };
  }
}

export function buildGoogleInviteEmail(params: {
  fullName: string;
  email: string;
  loginUrl: string;
}) {
  const name = escapeHtml(params.fullName);
  const email = escapeHtml(params.email);
  const url = escapeHtml(params.loginUrl);
  const subject = 'Welcome to Earthfoam CRM — Sign In with Google';
  const text = [
    `Hi ${params.fullName},`,
    ``,
    `You have been invited to Earthfoam CRM.`,
    `Sign in using Google Workspace with your email (${params.email}) at:`,
    params.loginUrl,
    ``,
    `— Earthfoam CRM`,
  ].join('\n');
  const html = `
  <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#F8F9FA; padding:24px; color:#1F2937;">
    <div style="max-width:520px; margin:0 auto; background:#FFFFFF; border:1px solid #E5E7EB; border-radius:12px; padding:28px;">
      <div style="font-size:16px; font-weight:800; color:#111827; margin-bottom:12px;">Earthfoam CRM</div>
      <p style="font-size:14px; line-height:1.6; margin:0 0 12px;">Hi ${name},</p>
      <p style="font-size:14px; line-height:1.6; margin:0 0 16px;">
        Your Earthfoam CRM account (<strong>${email}</strong>) is ready. Click below and choose <strong>Sign in with Google</strong> using your company email.
      </p>
      <p style="margin:20px 0;">
        <a href="${url}" style="display:inline-block; background:#C85A32; color:#FFFFFF; text-decoration:none; font-weight:700; font-size:14px; padding:10px 20px; border-radius:8px;">Open Earthfoam CRM</a>
      </p>
      <p style="font-size:12px; color:#6B7280; margin:16px 0 0;">If you have any trouble signing in, contact your CRM Administrator.</p>
    </div>
  </div>`;
  return { subject, text, html };
}

export function buildPasswordInviteEmail(params: {
  fullName: string;
  email: string;
  tempPassword: string;
  loginUrl: string;
  isReset?: boolean;
}) {
  const name = escapeHtml(params.fullName);
  const email = escapeHtml(params.email);
  const pw = escapeHtml(params.tempPassword);
  const url = escapeHtml(params.loginUrl);
  const subject = params.isReset
    ? 'Earthfoam CRM — Your Temporary Password Reset'
    : 'Welcome to Earthfoam CRM — Your Temporary Login Details';
  const heading = params.isReset
    ? 'An Administrator has reset your Earthfoam CRM password.'
    : 'Your Earthfoam CRM account has been created.';
  const text = [
    `Hi ${params.fullName},`,
    ``,
    heading,
    `Login URL: ${params.loginUrl}`,
    `Email: ${params.email}`,
    `Temporary Password: ${params.tempPassword}`,
    ``,
    `IMPORTANT: For your security, you will be required to set a new personal password immediately upon signing in.`,
    ``,
    `— Earthfoam CRM`,
  ].join('\n');
  const html = `
  <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#F8F9FA; padding:24px; color:#1F2937;">
    <div style="max-width:520px; margin:0 auto; background:#FFFFFF; border:1px solid #E5E7EB; border-radius:12px; padding:28px;">
      <div style="font-size:16px; font-weight:800; color:#111827; margin-bottom:12px;">Earthfoam CRM</div>
      <p style="font-size:14px; line-height:1.6; margin:0 0 12px;">Hi ${name},</p>
      <p style="font-size:14px; line-height:1.6; margin:0 0 16px;">${escapeHtml(heading)}</p>
      <div style="background:#F3F4F6; border:1px solid #E5E7EB; border-radius:8px; padding:14px; margin:0 0 16px; font-size:13px;">
        <div style="margin-bottom:6px;"><strong>Email:</strong> ${email}</div>
        <div><strong>Temporary Password:</strong> <code style="background:#FFFFFF; padding:2px 6px; border-radius:4px; border:1px solid #D1D5DB; font-weight:700;">${pw}</code></div>
      </div>
      <p style="font-size:13px; color:#B45309; background:#FFFBEB; border:1px solid #FCD34D; border-radius:8px; padding:10px 12px; margin:0 0 18px;">
        For your security, you must change this temporary password immediately after signing in.
      </p>
      <p style="margin:0 0 16px;">
        <a href="${url}" style="display:inline-block; background:#C85A32; color:#FFFFFF; text-decoration:none; font-weight:700; font-size:14px; padding:10px 20px; border-radius:8px;">Sign In to Earthfoam CRM</a>
      </p>
      <p style="font-size:12px; color:#6B7280; margin:0;">If you did not expect this email, contact your CRM Administrator immediately.</p>
    </div>
  </div>`;
  return { subject, text, html };
}
