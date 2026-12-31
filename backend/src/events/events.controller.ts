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
