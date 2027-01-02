import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser, JwtAuthGuard, RequirePermission, Roles, RolesGuard } from '../auth/auth.guard';
import { CrmAuthUser } from '../common/visibility.util';
import { CompaniesService } from './companies.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @RequirePermission('companies', 'VIEW')
  @Get()
  list(@CurrentUser() user: CrmAuthUser, @Query() query: Record<string, string>) {
    return this.companies.list(user, query);
  }

  @RequirePermission('companies', 'VIEW')
  @Get('options')
  listOptions(@CurrentUser() user: CrmAuthUser, @Query('division') division?: string) {
    return this.companies.listOptions(user, division ? Number(division) : null);
  }

  @RequirePermission('companies', 'FULL')
  @Post('import-excel')
  @UseInterceptors(FileInterceptor('file'))
  importExcel(
    @CurrentUser() user: CrmAuthUser,
    @UploadedFile() file: Express.Multer.File,
    @Body('erp_company_id') division?: string,
  ) {
    if (!file?.buffer) throw new BadRequestException('Please upload an .xlsx file.');
    return this.companies.importExcel(
      user,
      file.buffer,
      division ? Number(division) : undefined,
    );
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Post('sync-erp')
  syncErp(@CurrentUser() user: CrmAuthUser, @Body() body: { division?: number }) {
    return this.companies.syncFromErp(user, body?.division ? Number(body.division) : undefined);
  }

  @RequirePermission('companies', 'FULL')
  @Post('merge')
  merge(
    @CurrentUser() user: CrmAuthUser,
    @Body() body: { sourceId: number; targetId: number },
  ) {
    return this.companies.mergeCompanies(user, Number(body?.sourceId), Number(body?.targetId));
  }

  @RequirePermission('companies', 'VIEW')
  @Get('check-duplicate')
  checkDuplicate(
    @CurrentUser() user: CrmAuthUser,
    @Query('name') name: string,
    @Query('division') division?: string,
  ) {
    return this.companies.checkDuplicate(user, name, division ? Number(division) : undefined);
  }

  @Get('import-template')
  async downloadTemplate(@Res() res: Response) {
    const buffer = await this.companies.getImportTemplate();
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="Earthfoam_CRM_Import_Template.xlsx"',
    });
    res.send(buffer);
  }

  @RequirePermission('companies', 'VIEW')
  @Get('emails')
  listEmails(@CurrentUser() user: CrmAuthUser, @Query() query: Record<string, string>) {
    return this.companies.listEmails(user, query);
  }

  @RequirePermission('companies', 'VIEW')
  @Get('emails/attachments/:attId/url')
  getAttachmentUrl(@CurrentUser() user: CrmAuthUser, @Param('attId') attId: string) {
    return this.companies.getAttachmentPresignedUrl(user, Number(attId));
  }

  @RequirePermission('companies', 'VIEW')
  @Post('ai-prospects/search')
  searchAiProspects(
    @CurrentUser() user: CrmAuthUser,
    @Body()
    body: {
      prompt?: string;
      country?: string;
      count?: number;
      excludeExisting?: boolean;
      skipSeen?: boolean;
      excludeNames?: string[];
      lookalikeCompanyIds?: number[];
      division?: number;
      qualifyingQuestions?: string[];
    },
  ) {
    return this.companies.searchAiProspects(user, body);
  }

  @RequirePermission('companies', 'VIEW')
  @Post('ai-prospects/dismiss')
  dismissAiProspect(
    @CurrentUser() user: CrmAuthUser,
    @Body() body: { name: string; email_domain?: string | null },
  ) {
    return this.companies.dismissAiProspect(user, body);
  }

  @RequirePermission('companies', 'EDIT')
  @Delete('ai-prospects/history')
  clearAiProspectHistory(@CurrentUser() user: CrmAuthUser) {
    return this.companies.clearAiProspectHistory(user);
  }

  @RequirePermission('companies', 'VIEW')
  @Post('ai-prospects/deep-dive')
  deepDiveAiProspect(
    @CurrentUser() user: CrmAuthUser,
    @Body()
    body: {
      name: string;
      website?: string;
      country?: string;
      summary?: string;
      qualifyingQuestions?: string[];
      division?: number;
    },
  ) {
    return this.companies.deepDiveAiProspect(user, body);
  }

  @RequirePermission('companies', 'VIEW')
  @Post('ai-prospects/find-contacts')
  findKeyContacts(
    @CurrentUser() user: CrmAuthUser,
    @Body()
    body: {
      companyId?: number;
      name?: string;
      website?: string;
      country?: string;
    },
  ) {
    return this.companies.findKeyContactsWithAi(user, body);
  }

  @RequirePermission('companies', 'VIEW')
  @Post('ai-prospects/export')
  async exportAiProspects(
    @Body() body: { prospects: any[]; searchPrompt?: string },
    @Res() res: Response,
  ) {
    const buffer = await this.companies.exportAiProspectsExcel(body);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="Earthfoam_AI_Prospects.xlsx"',
    });
    res.send(buffer);
  }

  @RequirePermission('companies', 'VIEW')
  @Get(':id')
  getOne(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.companies.getOne(user, Number(id));
  }

  @RequirePermission('companies', 'VIEW')
  @Get(':id/erp-samples')
  getErpSamples(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.companies.getErpSamples(user, Number(id));
  }

  @RequirePermission('companies', 'VIEW')
  @Post(':id/emails/summarize')
  summarizeEmails(
    @CurrentUser() user: CrmAuthUser,
    @Param('id') id: string,
    @Body() body: { count?: number; mode?: 'short' | 'detailed'; emailIds?: number[] },
  ) {
    return this.companies.summarizeCompanyEmails(
      user,
      Number(id),
      body?.count,
      body?.mode,
      body?.emailIds,
    );
  }

  @RequirePermission('companies', 'VIEW')
  @Get(':id/ai-research')
  getAiResearch(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.companies.getCompanyAiResearch(user, Number(id));
  }

  @RequirePermission('companies', 'VIEW')
  @Post(':id/ai-research')
  runAiResearch(
    @CurrentUser() user: CrmAuthUser,
    @Param('id') id: string,
    @Body() body: { refresh?: boolean; qualifyingQuestions?: string[] },
  ) {
    return this.companies.researchCompanyWithAi(
      user,
      Number(id),
      Boolean(body?.refresh),
      body?.qualifyingQuestions,
    );
  }

  @RequirePermission('companies', 'EDIT')
  @Patch(':id/ai-research/qualifying')
  updateAiResearchQualifying(
    @CurrentUser() user: CrmAuthUser,
    @Param('id') id: string,
    @Body() body: { qualifying_answers: any[] },
  ) {
    return this.companies.updateCompanyQualifyingAnswers(user, Number(id), body);
  }

  @RequirePermission('companies', 'EDIT')
  @Post()
  create(@CurrentUser() user: CrmAuthUser, @Body() body: any) {
    return this.companies.create(user, body);
  }

  @RequirePermission('companies', 'EDIT')
  @Patch(':id')
  update(@CurrentUser() user: CrmAuthUser, @Param('id') id: string, @Body() body: any) {
    return this.companies.update(user, Number(id), body);
  }

  @RequirePermission('companies', 'FULL')
  @Delete(':id')
  remove(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.companies.softDelete(user, Number(id));
  }

  @RequirePermission('companies', 'EDIT')
  @Post(':id/promote')
  promote(
    @CurrentUser() user: CrmAuthUser,
    @Param('id') id: string,
    @Body() body: { target_type: 'SAMPLE' | 'CURRENT' },
  ) {
    return this.companies.promote(user, Number(id), body?.target_type);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Patch('emails/thread-privacy')
  setThreadPrivacy(
    @CurrentUser() user: CrmAuthUser,
    @Body() body: { company_id: number; thread_key: string; is_private: boolean },
  ) {
    return this.companies.setThreadPrivacy(
      user,
      Number(body?.company_id),
      String(body?.thread_key || ''),
      Boolean(body?.is_private),
    );
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Patch('emails/:emailId/privacy')
  setEmailPrivacy(
    @CurrentUser() user: CrmAuthUser,
    @Param('emailId') emailId: string,
    @Body() body: { is_private: boolean },
  ) {
    return this.companies.setEmailPrivacy(user, Number(emailId), Boolean(body?.is_private));
  }

  @RequirePermission('companies', 'EDIT')
  @Patch('emails/:emailId/pin')
  togglePinEmail(@CurrentUser() user: CrmAuthUser, @Param('emailId') emailId: string) {
    return this.companies.togglePinEmail(user, Number(emailId));
  }
}
