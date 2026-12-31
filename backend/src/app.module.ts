import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AdminController } from './admin/admin.controller';
import { AdminService } from './admin/admin.service';
import { AuthController } from './auth/auth.controller';
import { JwtAuthGuard, RolesGuard } from './auth/auth.guard';
import { AuthService } from './auth/auth.service';
import { CampaignsController } from './campaigns/campaigns.controller';
import { CampaignsService } from './campaigns/campaigns.service';
import { CompaniesController } from './companies/companies.controller';
import { CompaniesService } from './companies/companies.service';
import { ContactsController } from './contacts/contacts.controller';
import { ContactsService } from './contacts/contacts.service';
import { DbService } from './db/db.service';
import { ErpApiKeyGuard } from './erp-bridge/erp-api-key.guard';
import { ErpBridgeService } from './erp-bridge/erp-bridge.service';
import { ErpWebhookController } from './erp-bridge/erp-webhook.controller';
import { EventsController } from './events/events.controller';
import { EventsService } from './events/events.service';
import { MailSyncController } from './mail-sync/mail-sync.controller';
import { MailSyncService } from './mail-sync/mail-sync.service';
import { OpportunitiesController } from './opportunities/opportunities.controller';
import { OpportunitiesService } from './opportunities/opportunities.service';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true })],
  controllers: [
    AuthController,
    CompaniesController,
    ContactsController,
    OpportunitiesController,
    CampaignsController,
    MailSyncController,
    AdminController,
    ErpWebhookController,
    EventsController,
  ],
  providers: [
    DbService,
    JwtAuthGuard,
    RolesGuard,
    ErpApiKeyGuard,
    ErpBridgeService,
    AuthService,
    CompaniesService,
    ContactsService,
    OpportunitiesService,
    CampaignsService,
    MailSyncService,
    AdminService,
    EventsService,
  ],
})
export class AppModule {}
