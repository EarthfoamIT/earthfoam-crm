import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guard';
import { CrmAuthUser } from '../common/visibility.util';
import { EventsService } from './events.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  list(@CurrentUser() user: CrmAuthUser, @Query() query: Record<string, string>) {
    return this.events.listEvents(user, query);
  }

  @Get('company/:country')
  getCompanyUpcoming(@Param('country') country: string) {
    return this.events.getCompanyUpcoming(country);
  }

  @Post('generate-greeting')
  generateGreeting(
    @Body()
    body: {
      eventTitle: string;
      country?: string;
      tone?: 'warm' | 'formal' | 'short';
      customerType?: string;
      currentSubject?: string;
      currentBodyText?: string;
      refinementInstruction?: string;
    },
  ) {
    return this.events.generateHolidayGreeting(body);
  }

  @Get('greeting-card-quota')
  getGreetingCardQuota(@CurrentUser() user: CrmAuthUser) {
    return this.events.getGreetingCardQuota(user);
  }

  @Get('greeting-cards')
  listSavedGreetingCards() {
    return this.events.listSavedGreetingCards();
  }

  @Post('greeting-card-concepts')
  pitchGreetingCardConcepts(
    @Body()
    body: {
      eventTitle: string;
      country?: string;
      style?: 'cultural' | 'brand_twist';
      aspectRatio?: '1:1' | '16:9';
      languageMode?: 'english' | 'bilingual';
      customNote?: string;
    },
  ) {
    return this.events.pitchGreetingCardConcepts(body);
  }

  @Post('generate-greeting-card')
  generateGreetingCard(
    @CurrentUser() user: CrmAuthUser,
    @Body()
    body: {
      eventTitle: string;
      country?: string;
      style?: 'cultural' | 'brand_twist';
      aspectRatio?: '1:1' | '16:9';
      languageMode?: 'english' | 'bilingual';
      customNote?: string;
      forceRefresh?: boolean;
      refinementInstruction?: string;
      previousImageDataUrl?: string;
      previousCacheKey?: string;
      previousConcept?: string;
      selectedConcept?: string;
      selectedImagePrompt?: string;
      referenceImageDataUrl?: string;
    },
  ) {
    return this.events.generateHolidayGreetingCard(user, body);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Post('override')
  saveOverride(@CurrentUser() user: CrmAuthUser, @Body() body: any) {
    return this.events.saveOverride(user, body);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Post('custom')
  createCustom(@CurrentUser() user: CrmAuthUser, @Body() body: any) {
    return this.events.createCustom(user, body);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.events.deleteEvent(Number(id));
  }
}
