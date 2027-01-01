import { Body, Controller, Delete, Get, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guard';
import { CrmAuthUser } from '../common/visibility.util';
import { MailSyncService } from './mail-sync.service';

@Controller('mail-accounts')
export class MailSyncController {
  constructor(private readonly mailSync: MailSyncService) {}

  @UseGuards(JwtAuthGuard)
  @Get('me')
  getMine(@CurrentUser() user: CrmAuthUser) {
    return this.mailSync.getMyAccounts(user.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN', 'MANAGER')
  @Get('team-status')
  getTeamStatus(@CurrentUser() user: CrmAuthUser) {
    return this.mailSync.getTeamSyncStatus(user);
  }

  @UseGuards(JwtAuthGuard)
  @Post('imap')
  connectImap(@CurrentUser() user: CrmAuthUser, @Body() body: any) {
    return this.mailSync.connectImap(user, body);
  }

  @UseGuards(JwtAuthGuard)
  @Get('gmail/connect')
  connectGmail(@CurrentUser() user: CrmAuthUser) {
    return this.mailSync.getGmailConnectUrl(user);
  }

  @Get('gmail/callback')
  async gmailCallback(
    @Res() res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') error?: string,
  ) {
    const redirectUrl = await this.mailSync.handleGmailCallback(code, state, error);
    return res.redirect(redirectUrl);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/sync-now')
  syncNow(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.mailSync.syncNow(user, Number(id));
  }

  @UseGuards(JwtAuthGuard)
  @Delete(':id')
  disconnect(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.mailSync.disconnect(user.id, Number(id));
  }
}
