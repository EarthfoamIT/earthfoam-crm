import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { signHmacRequest, timingSafeEqualStr } from '../common/crypto.util';

@Injectable()
export class ErpApiKeyGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const apiKey = String(req.headers['x-crm-api-key'] || '');
    const timestamp = String(req.headers['x-crm-timestamp'] || '');
    const signature = String(req.headers['x-crm-signature'] || '');

    const expectedKey = this.config.get<string>('ERP_BRIDGE_API_KEY', '');
    const hmacSecret = this.config.get<string>('ERP_BRIDGE_HMAC_SECRET', '');

    if (!expectedKey || !hmacSecret) {
      throw new UnauthorizedException('ERP bridge secrets are not configured.');
    }
    if (!timingSafeEqualStr(apiKey, expectedKey)) {
      throw new UnauthorizedException('Invalid ERP API key.');
    }

    const tsNum = Number(timestamp);
    if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > 5 * 60 * 1000) {
      throw new UnauthorizedException('Expired or invalid request timestamp.');
    }

    const bodyString = req.body && Object.keys(req.body).length > 0 ? JSON.stringify(req.body) : '';
    const expectedSig = signHmacRequest(hmacSecret, req.method, req.originalUrl, timestamp, bodyString);
    if (!timingSafeEqualStr(signature, expectedSig)) {
      throw new UnauthorizedException('Invalid HMAC signature.');
    }
    return true;
  }
}
