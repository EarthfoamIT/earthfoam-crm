import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import { DbService } from '../db/db.service';
import { getRequiredJwtSecret } from '../common/jwt.util';
import {
  AccessLevel,
  CrmAuthUser,
  CrmModuleKey,
  hasModuleAccess,
  parseUserPermissions,
} from '../common/visibility.util';

export const ROLES_KEY = 'crm_roles';
export const Roles = (...roles: CrmAuthUser['role'][]) => SetMetadata(ROLES_KEY, roles);

export const PERMISSIONS_KEY = 'crm_permissions';
export const RequirePermission = (module: CrmModuleKey, minLevel: AccessLevel) =>
  SetMetadata(PERMISSIONS_KEY, { module, minLevel });

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): CrmAuthUser => {
    const req = ctx.switchToHttp().getRequest();
    return req.user;
  },
);

function extractCookie(cookieHeader: string | undefined, name: string): string {
  if (!cookieHeader) return '';
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return '';
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService,
    private readonly db: DbService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const cookieToken = extractCookie(
      typeof req.headers['cookie'] === 'string' ? req.headers['cookie'] : undefined,
      'ef_crm_session',
    );
    const authHeader = String(req.headers['authorization'] || '');
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const token = cookieToken || bearerToken;
    if (!token) throw new UnauthorizedException('Missing authentication token.');

    let payload: any;
    try {
      payload = jwt.verify(token, getRequiredJwtSecret(this.config));
    } catch {
      throw new UnauthorizedException('Invalid or expired token.');
    }

    const users = await this.db.query<any[]>(
      `SELECT id, email, full_name, role, erp_company_id, erp_user_id,
              managed_regions, managed_countries, permissions_json, is_active, must_change_password
       FROM crm_users WHERE id = ? LIMIT 1`,
      [payload.sub],
    );
    const user = users?.[0];
    if (!user || !user.is_active) {
      throw new UnauthorizedException('User account is inactive or not found.');
    }

    if (Number(user.must_change_password) === 1) {
      const reqPath = String(req.path || req.originalUrl || '').split('?')[0];
      const allowedPaths = new Set([
        '/api/auth/me',
        '/api/auth/password-policy',
        '/api/auth/change-password',
        '/api/auth/logout',
      ]);
      if (!allowedPaths.has(reqPath)) {
        throw new ForbiddenException(
          'You must change your temporary password before accessing the CRM.',
        );
      }
    }

    const teams = await this.db.query<any[]>(
      `SELECT team_id FROM crm_team_members WHERE user_id = ?`,
      [user.id],
    );

    const authUser: CrmAuthUser = {
      id: Number(user.id),
      email: user.email,
      full_name: user.full_name,
      role: user.role,
      erp_company_id: user.erp_company_id !== null ? Number(user.erp_company_id) : null,
      erp_user_id: user.erp_user_id !== null ? Number(user.erp_user_id) : null,
      managed_regions: user.managed_regions || null,
      managed_countries: user.managed_countries || null,
      teamIds: teams.map((t) => Number(t.team_id)),
      permissions: parseUserPermissions(user.role, user.permissions_json),
    };
    req.user = authUser;

    const permReq = this.reflector.getAllAndOverride<{
      module: CrmModuleKey;
      minLevel: AccessLevel;
    }>(PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);
    if (permReq && !hasModuleAccess(authUser, permReq.module, permReq.minLevel)) {
      throw new ForbiddenException(
        `You do not have ${permReq.minLevel} access for ${permReq.module}.`,
      );
    }

    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<CrmAuthUser['role'][]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;
    const req = context.switchToHttp().getRequest();
    const user: CrmAuthUser | undefined = req.user;
    if (!user || !required.includes(user.role)) {
      throw new ForbiddenException('Insufficient CRM permissions.');
    }
    return true;
  }
}
