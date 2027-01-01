import { Body, Controller, Delete, Get, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { CurrentUser, JwtAuthGuard, RequirePermission } from '../auth/auth.guard';
import { CrmAuthUser } from '../common/visibility.util';
import { CampaignsService } from './campaigns.service';

@UseGuards(JwtAuthGuard)
@Controller('campaigns')
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @RequirePermission('campaigns', 'VIEW')
  @Get()
  list(@CurrentUser() user: CrmAuthUser, @Query('division') division?: string) {
    return this.campaigns.listCampaigns(user, division ? Number(division) : null);
  }

  @RequirePermission('campaigns', 'VIEW')
  @Get('templates')
  getTemplates(@CurrentUser() user: CrmAuthUser) {
    return this.campaigns.getTemplates(user);
  }

  @RequirePermission('campaigns', 'EDIT')
  @Post('templates')
  createTemplate(@CurrentUser() user: CrmAuthUser, @Body() body: any) {
    return this.campaigns.createTemplate(user, body);
  }

  @RequirePermission('campaigns', 'FULL')
  @Delete('templates/:id')
  deleteTemplate(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.campaigns.deleteTemplate(user, Number(id));
  }

  @RequirePermission('campaigns', 'VIEW')
  @Post('preview')
  preview(@CurrentUser() user: CrmAuthUser, @Body() body: Record<string, any>) {
    return this.campaigns.getAudience(user, body || {});
  }

  @RequirePermission('campaigns', 'FULL')
  @Post('send')
  send(@CurrentUser() user: CrmAuthUser, @Body() body: Record<string, any>) {
    return this.campaigns.sendCampaign(user, body || {});
  }

  @RequirePermission('campaigns', 'EDIT')
  @Post('export-excel')
  async exportExcel(
    @CurrentUser() user: CrmAuthUser,
    @Body() body: Record<string, any>,
    @Res() res: Response,
  ) {
    const buffer = await this.campaigns.exportExcel(user, body || {});
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="Earthfoam_CRM_Email_List.xlsx"');
    res.send(buffer);
  }
}
