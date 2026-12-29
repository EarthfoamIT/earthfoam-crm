import { Body, Controller, Delete, Get, Param, Post, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { CurrentUser, JwtAuthGuard } from '../auth/auth.guard';
import { CrmAuthUser } from '../common/visibility.util';
import { CampaignsService } from './campaigns.service';

@UseGuards(JwtAuthGuard)
@Controller('campaigns')
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get()
  list() {
    return this.campaigns.listCampaigns();
  }

  @Get('templates')
  getTemplates(@CurrentUser() user: CrmAuthUser) {
    return this.campaigns.getTemplates(user);
  }

  @Post('templates')
  createTemplate(@CurrentUser() user: CrmAuthUser, @Body() body: any) {
    return this.campaigns.createTemplate(user, body);
  }

  @Delete('templates/:id')
  deleteTemplate(@Param('id') id: string) {
    return this.campaigns.deleteTemplate(Number(id));
  }

  @Post('preview')
  preview(@CurrentUser() user: CrmAuthUser, @Body() body: Record<string, any>) {
    return this.campaigns.getAudience(user, body || {});
  }

  @Post('send')
  send(@CurrentUser() user: CrmAuthUser, @Body() body: Record<string, any>) {
    return this.campaigns.sendCampaign(user, body || {});
  }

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
