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
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guard';
import { CrmAuthUser } from '../common/visibility.util';
import { CompaniesService } from './companies.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get()
  list(@CurrentUser() user: CrmAuthUser, @Query() query: Record<string, string>) {
    return this.companies.list(user, query);
  }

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

  @Post('merge')
  merge(
    @CurrentUser() user: CrmAuthUser,
    @Body() body: { sourceId: number; targetId: number },
  ) {
    return this.companies.mergeCompanies(user, Number(body?.sourceId), Number(body?.targetId));
  }

  @Get('emails')
  listEmails(@CurrentUser() user: CrmAuthUser, @Query() query: Record<string, string>) {
    return this.companies.listEmails(user, query);
  }

  @Get(':id')
  getOne(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.companies.getOne(user, Number(id));
  }

  @Get(':id/erp-samples')
  getErpSamples(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.companies.getErpSamples(user, Number(id));
  }

  @Post()
  create(@CurrentUser() user: CrmAuthUser, @Body() body: any) {
    return this.companies.create(user, body);
  }

  @Patch(':id')
  update(@CurrentUser() user: CrmAuthUser, @Param('id') id: string, @Body() body: any) {
    return this.companies.update(user, Number(id), body);
  }

  @Delete(':id')
  remove(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.companies.softDelete(user, Number(id));
  }

  @Post(':id/promote')
  promote(
    @CurrentUser() user: CrmAuthUser,
    @Param('id') id: string,
    @Body() body: { target_type: 'SAMPLE' | 'CURRENT' },
  ) {
    return this.companies.promote(user, Number(id), body?.target_type);
  }

  @Patch('emails/:emailId/pin')
  togglePinEmail(@CurrentUser() user: CrmAuthUser, @Param('emailId') emailId: string) {
    return this.companies.togglePinEmail(user, Number(emailId));
  }
}
