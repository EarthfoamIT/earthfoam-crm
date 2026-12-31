import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, JwtAuthGuard, RequirePermission } from '../auth/auth.guard';
import { CrmAuthUser } from '../common/visibility.util';
import { OpportunitiesService } from './opportunities.service';

@UseGuards(JwtAuthGuard)
@Controller('opportunities')
export class OpportunitiesController {
  constructor(private readonly opps: OpportunitiesService) {}

  @RequirePermission('opportunities', 'VIEW')
  @Get()
  list(@CurrentUser() user: CrmAuthUser, @Query() query: Record<string, string>) {
    return this.opps.list(user, query);
  }

  @RequirePermission('opportunities', 'EDIT')
  @Post()
  create(@CurrentUser() user: CrmAuthUser, @Body() body: any) {
    return this.opps.create(user, body);
  }

  @RequirePermission('opportunities', 'EDIT')
  @Patch(':id')
  update(@CurrentUser() user: CrmAuthUser, @Param('id') id: string, @Body() body: any) {
    return this.opps.update(user, Number(id), body);
  }

  @RequirePermission('opportunities', 'VIEW')
  @Get(':id/activities')
  getActivities(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.opps.getActivities(user, Number(id));
  }

  @RequirePermission('opportunities', 'EDIT')
  @Patch(':id/stage')
  moveStage(
    @CurrentUser() user: CrmAuthUser,
    @Param('id') id: string,
    @Body() body: { stage_id: number; lost_reason?: string; note?: string },
  ) {
    return this.opps.moveStage(
      user,
      Number(id),
      Number(body?.stage_id),
      body?.lost_reason,
      body?.note,
    );
  }

  @RequirePermission('opportunities', 'FULL')
  @Delete(':id')
  remove(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.opps.softDelete(user, Number(id));
  }
}
