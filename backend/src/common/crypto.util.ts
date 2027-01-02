import crypto from 'crypto';

const ALGO = 'aes-256-gcm';

function getKey(hexKey: string): Buffer {
  const clean = (hexKey || '').trim();
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error('MAIL_ENCRYPTION_KEY must be 64 hex characters (32 bytes).');
  }
  return Buffer.from(clean, 'hex');
}

export function encryptSecret(plainText: string, hexKey: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, getKey(hexKey), iv, { authTagLength: 16 });
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string, hexKey: string): string {
  const [ivHex, tagHex, encHex] = String(payload || '').split(':');
  if (!ivHex || !tagHex || !encHex) {
    throw new Error('Invalid encrypted payload format.');
  }
  const decipher = crypto.createDecipheriv(ALGO, getKey(hexKey), Buffer.from(ivHex, 'hex'), {
    authTagLength: 16,
  });
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function signHmacRequest(
  secret: string,
  method: string,
  path: string,
  timestamp: string,
  bodyString: string,
): string {
  const canonical = `${method.toUpperCase()}\n${path}\n${timestamp}\n${bodyString}`;
  return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
