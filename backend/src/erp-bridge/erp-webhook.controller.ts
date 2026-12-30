import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ErpApiKeyGuard } from './erp-api-key.guard';
import { CompaniesService } from '../companies/companies.service';

@UseGuards(ErpApiKeyGuard)
@Controller('erp-webhook')
export class ErpWebhookController {
  constructor(private readonly companies: CompaniesService) {}

  @Post('customer-sync')
  syncCustomer(@Body() body: any) {
    return this.companies.upsertFromErpWebhook(body);
  }
}
