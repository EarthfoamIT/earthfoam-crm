import { ConfigService } from '@nestjs/config';

export function getRequiredJwtSecret(config: ConfigService): string {
  const secret = (config.get<string>('JWT_SECRET') || process.env.JWT_SECRET || '').trim();
  if (!secret) {
    throw new Error('JWT_SECRET environment variable is required.');
  }
  return secret;
}
