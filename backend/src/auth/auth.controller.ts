import { Body, Controller, Get, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthService } from './auth.service';
import { CurrentUser, JwtAuthGuard } from './auth.guard';
import { CrmAuthUser } from '../common/visibility.util';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  login(@Body() body: { email: string; password: string }) {
    return this.auth.login(body?.email, body?.password);
  }

  @Get('google/url')
  getGoogleUrl() {
    return this.auth.getGoogleLoginUrl();
  }

  @Get('google/callback')
  async googleCallback(
    @Res() res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') error?: string,
  ) {
    const redirectUrl = await this.auth.handleGoogleCallback(code, state, error);
    return res.redirect(redirectUrl);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@CurrentUser() user: CrmAuthUser) {
    return this.auth.getProfile(user.id);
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
