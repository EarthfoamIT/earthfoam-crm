import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guard';
import { CrmAuthUser } from '../common/visibility.util';
import { SL_CITIES, SL_DISTRICTS_TO_PROVINCE } from '../common/sri-lanka-geo.util';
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

  @Get('sl-locations')
  getSriLankaLocations() {
    const provinces = Array.from(new Set(Object.values(SL_DISTRICTS_TO_PROVINCE)));
    const districts = Object.entries(SL_DISTRICTS_TO_PROVINCE).map(([district, province]) => ({
      district,
      province,
    }));
    return { cities: SL_CITIES, districts, provinces };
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
  createTeam(
    @CurrentUser() user: CrmAuthUser,
    @Body() body: { name: string; erp_company_id: number; region?: string },
  ) {
    return this.admin.createTeam(user, body);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Patch('teams/:id')
  updateTeam(@CurrentUser() user: CrmAuthUser, @Param('id') id: string, @Body() body: any) {
    return this.admin.updateTeam(user, Number(id), body);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Delete('teams/:id')
  deleteTeam(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.admin.softDeleteTeam(user, Number(id));
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN', 'MANAGER')
  @Get('teams/:id/members')
  getTeamMembers(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.admin.getTeamMembers(user, Number(id));
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN', 'MANAGER')
  @Post('teams/:id/members')
  addTeamMember(
    @CurrentUser() user: CrmAuthUser,
    @Param('id') id: string,
    @Body() body: { user_id: number; team_role?: 'LEAD' | 'MEMBER' },
  ) {
    return this.admin.addTeamMember(
      user,
      Number(id),
      Number(body?.user_id),
      body?.team_role || 'MEMBER',
    );
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN', 'MANAGER')
  @Delete('teams/:id/members/:userId')
  removeTeamMember(
    @CurrentUser() user: CrmAuthUser,
    @Param('id') id: string,
    @Param('userId') userId: string,
  ) {
    return this.admin.removeTeamMember(user, Number(id), Number(userId));
  }

  @Get('users')
  getUsers(@CurrentUser() user: CrmAuthUser) {
    return this.admin.getUsers(user);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Post('users')
  inviteUser(@CurrentUser() user: CrmAuthUser, @Body() body: any) {
    return this.admin.inviteUser(user, body);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Patch('users/:id')
  updateUser(@CurrentUser() user: CrmAuthUser, @Param('id') id: string, @Body() body: any) {
    return this.admin.updateUser(user, Number(id), body);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN', 'MANAGER')
  @Get('users/:id/accessible-companies')
  getUserAccessibleCompanies(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.admin.getUserAccessibleCompanies(user, Number(id));
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Post('users/:id/unlock')
  unlockUser(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.admin.unlockUser(user, Number(id));
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Post('users/:id/resend-invite')
  resendUserInvite(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.admin.resendUserInvite(user, Number(id));
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Post('users/:id/reset-password')
  resetUserPassword(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.admin.resetUserPassword(user, Number(id));
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Get('security/policy')
  getSecurityPolicy() {
    return this.admin.getSecurityPolicyForAdmin();
  }

  @Roles('SUPER_ADMIN')
  @Put('security/policy')
  updateSecurityPolicy(@CurrentUser() user: CrmAuthUser, @Body() body: any) {
    return this.admin.updateSecurityPolicyForAdmin(user, body);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Get('security/audit-logs')
  getSecurityAuditLogs(
    @CurrentUser() user: CrmAuthUser,
    @Query() query: Record<string, string>,
  ) {
    return this.admin.getSecurityAuditLogs(user, query);
  }

  @Roles('SUPER_ADMIN', 'DIVISION_ADMIN')
  @Get('security/audit-logs/export')
  async exportSecurityAuditLogs(
    @CurrentUser() user: CrmAuthUser,
    @Query() query: Record<string, string>,
    @Res() res: Response,
  ) {
    const csv = await this.admin.exportSecurityAuditLogsCsv(user, query);
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="earthfoam-security-audit-log.csv"',
    });
    res.send(csv);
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
