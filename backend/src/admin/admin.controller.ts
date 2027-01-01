import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guard';
import { CrmAuthUser } from '../common/visibility.util';
import { ErpBridgeService } from '../erp-bridge/erp-bridge.service';
import { AdminService } from './admin.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly erpBridge: ErpBridgeService,
  ) {}

  @Get('countries')
  getCountries() {
    return this.admin.getCountries();
  }

  @Get('stages')
  getStages(@CurrentUser() user: CrmAuthUser, @Query('division') division?: string) {
    return this.admin.getStages(user, division ? Number(division) : null);
  }

  @Get('teams')
  getTeams(@CurrentUser() user: CrmAuthUser) {
    return this.admin.getTeams(user);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Post('teams')
  createTeam(@Body() body: { name: string; erp_company_id: number; region?: string }) {
    return this.admin.createTeam(body);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Patch('teams/:id')
  updateTeam(@Param('id') id: string, @Body() body: any) {
    return this.admin.updateTeam(Number(id), body);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Delete('teams/:id')
  deleteTeam(@Param('id') id: string) {
    return this.admin.softDeleteTeam(Number(id));
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN', 'MANAGER')
  @Get('teams/:id/members')
  getTeamMembers(@Param('id') id: string) {
    return this.admin.getTeamMembers(Number(id));
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN', 'MANAGER')
  @Post('teams/:id/members')
  addTeamMember(
    @Param('id') id: string,
    @Body() body: { user_id: number; team_role?: 'LEAD' | 'MEMBER' },
  ) {
    return this.admin.addTeamMember(Number(id), Number(body?.user_id), body?.team_role || 'MEMBER');
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN', 'MANAGER')
  @Delete('teams/:id/members/:userId')
  removeTeamMember(@Param('id') id: string, @Param('userId') userId: string) {
    return this.admin.removeTeamMember(Number(id), Number(userId));
  }

  @Get('users')
  getUsers(@CurrentUser() user: CrmAuthUser) {
    return this.admin.getUsers(user);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Post('users')
  inviteUser(@Body() body: any) {
    return this.admin.inviteUser(body);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Patch('users/:id')
  updateUser(@Param('id') id: string, @Body() body: any) {
    return this.admin.updateUser(Number(id), body);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN', 'MANAGER')
  @Get('users/:id/accessible-companies')
  getUserAccessibleCompanies(@Param('id') id: string) {
    return this.admin.getUserAccessibleCompanies(Number(id));
  }

  @Get('search')
  globalSearch(@CurrentUser() user: CrmAuthUser, @Query('q') q: string) {
    return this.admin.globalSearch(user, q);
  }

  @Get('view-prefs/:screenKey')
  getViewPrefs(@CurrentUser() user: CrmAuthUser, @Param('screenKey') screenKey: string) {
    return this.admin.getViewPrefs(user.id, screenKey);
  }

  @Put('view-prefs/:screenKey')
  saveViewPrefs(
    @CurrentUser() user: CrmAuthUser,
    @Param('screenKey') screenKey: string,
    @Body() body: any,
  ) {
    return this.admin.saveViewPrefs(user.id, screenKey, body);
  }

  @Post('activities')
  createActivity(@CurrentUser() user: CrmAuthUser, @Body() body: any) {
    return this.admin.createActivity(user, body);
  }

  @Patch('activities/:id')
  updateActivityNote(
    @CurrentUser() user: CrmAuthUser,
    @Param('id') id: string,
    @Body() body: { body?: string | null },
  ) {
    return this.admin.updateActivityNote(user, Number(id), body?.body);
  }

  @Get('tasks')
  getTasks(@CurrentUser() user: CrmAuthUser) {
    return this.admin.getTasks(user);
  }

  @Patch('tasks/:id/toggle')
  toggleTask(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.admin.toggleTask(user, Number(id));
  }

  @Get('dashboard/summary')
  getDashboardSummary(@CurrentUser() user: CrmAuthUser, @Query('division') division?: string) {
    return this.admin.getDashboardSummary(user, division ? Number(division) : null);
  }

  @Get('dashboard/close-month-deals')
  getCloseMonthDeals(
    @CurrentUser() user: CrmAuthUser,
    @Query('month') month: string,
    @Query('division') division?: string,
  ) {
    return this.admin.getCloseMonthDeals(user, month, division ? Number(division) : null);
  }

  @Get('dashboard/ai-brief')
  getDashboardAiBrief(@CurrentUser() user: CrmAuthUser, @Query('division') division?: string) {
    return this.admin.getDashboardAiBrief(user, division ? Number(division) : null);
  }

  @Post('dashboard/ai-brief')
  generateDashboardAiBrief(
    @CurrentUser() user: CrmAuthUser,
    @Body() body?: { division?: number | null; refresh?: boolean },
  ) {
    return this.admin.generateDashboardAiBrief(
      user,
      body?.division ? Number(body.division) : null,
      Boolean(body?.refresh),
    );
  }

  @Post('copilot/ask')
  askCopilot(
    @CurrentUser() user: CrmAuthUser,
    @Body()
    body: {
      question: string;
      division?: number | null;
      history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    },
  ) {
    return this.admin.askCopilot(user, body);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Get('erp-bridge/status')
  getErpBridgeStatus() {
    return this.erpBridge.getStatus();
  }
}
