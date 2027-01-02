import { Body, Controller, Get, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { CurrentUser, JwtAuthGuard } from './auth.guard';
import { CrmAuthUser } from '../common/visibility.util';

const SESSION_COOKIE_NAME = 'ef_crm_session';
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function isSecureRequest(req: Request): boolean {
  const proto = String(req.headers?.['x-forwarded-proto'] || '').toLowerCase();
  return Boolean(req.secure || proto.includes('https') || process.env.NODE_ENV === 'production');
}

function setSessionCookie(req: Request, res: Response, token: string) {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isSecureRequest(req),
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_MS,
  });
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  async login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: { email: string; password: string },
  ) {
    const result = await this.auth.login(body?.email, body?.password, req);
    setSessionCookie(req, res, result.token);
    return {
      new_device_alert: result.new_device_alert,
      user: result.user,
    };
  }

  @Post('logout')
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: isSecureRequest(req),
      sameSite: 'lax',
      path: '/',
    });
    return { ok: true };
  }

  @Get('google/url')
  getGoogleUrl() {
    return this.auth.getGoogleLoginUrl();
  }

  @Get('google/callback')
  async googleCallback(
    @Req() req: Request,
    @Res() res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') error?: string,
  ) {
    const { redirectUrl, token } = await this.auth.handleGoogleCallback(code, state, error, req);
    if (token) {
      setSessionCookie(req, res, token);
    }
    return res.redirect(redirectUrl);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@CurrentUser() user: CrmAuthUser) {
    return this.auth.getProfile(user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Get('password-policy')
  passwordPolicy() {
    return this.auth.getActivePasswordPolicy();
  }

  @UseGuards(JwtAuthGuard)
  @Post('change-password')
  changePassword(
    @Req() req: Request,
    @CurrentUser() user: CrmAuthUser,
    @Body() body: { current_password: string; new_password: string },
  ) {
    return this.auth.changePassword(
      user.id,
      body?.current_password,
      body?.new_password,
      req,
    );
  }

  @UseGuards(JwtAuthGuard)
  @Put('me/signature')
  updateSignature(
    @CurrentUser() user: CrmAuthUser,
    @Body() body: { signature_html: string },
  ) {
    return this.auth.updateSignature(user.id, body?.signature_html);
  }
}
