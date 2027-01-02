import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import bcrypt from 'bcryptjs';
import { DbService } from '../db/db.service';
import { EventsService } from '../events/events.service';
import { ALLOWED_HELP_ROUTES, CRM_HELP_GUIDE } from './crm-help-guide';
import {
  CrmAuthUser,
  buildCompanyVisibilityWhere,
  buildOpportunityVisibilityWhere,
  emailPrivacySql,
  parseUserPermissions,
  splitCsv,
} from '../common/visibility.util';
import {
  assertPasswordNotReused,
  ensureSecurityTables,
  getSecurityPolicy,
  logSecurityEvent,
  recordPasswordHistory,
  updateSecurityPolicy,
  validatePasswordAgainstPolicy,
} from '../common/security.util';
import {
  buildGoogleInviteEmail,
  buildPasswordInviteEmail,
  generatePolicyCompliantTempPassword,
  sendSystemEmail,
} from '../common/mailer.util';
import { reserveDailyTextAiQuota } from '../common/ai-quota.util';

@Injectable()
export class AdminService {
  private aiBriefTableReady = false;

  constructor(
    private readonly db: DbService,
    private readonly eventsService: EventsService,
    private readonly config: ConfigService,
  ) {}

  getCountries() {
    return this.db.query(`SELECT * FROM crm_countries ORDER BY region ASC, country ASC`);
  }

  getStages(user: CrmAuthUser, division?: number | null) {
    if (user.role === 'SUPER_ADMIN' && (division === 3 || division === 7)) {
      return this.db.query(
        `SELECT * FROM crm_pipeline_stages WHERE erp_company_id = ? ORDER BY sort_order ASC`,
        [division],
      );
    }
    const div = user.erp_company_id ?? 3;
    return this.db.query(
      `SELECT * FROM crm_pipeline_stages WHERE erp_company_id = ? ORDER BY sort_order ASC`,
      [div],
    );
  }

  getTeams(user: CrmAuthUser) {
    if (user.role === 'SUPER_ADMIN') {
      return this.db.query(
        `SELECT t.*, (SELECT COUNT(*) FROM crm_team_members tm WHERE tm.team_id = t.id) AS member_count
         FROM crm_teams t WHERE t.is_active = 1 ORDER BY t.erp_company_id ASC, t.name ASC`,
      );
    }
    return this.db.query(
      `SELECT t.*, (SELECT COUNT(*) FROM crm_team_members tm WHERE tm.team_id = t.id) AS member_count
       FROM crm_teams t WHERE t.is_active = 1 AND t.erp_company_id = ? ORDER BY t.name ASC`,
      [user.erp_company_id ?? 3],
    );
  }

  private async assertTeamAccess(user: CrmAuthUser, teamId: number, requireAdmin = false) {
    const rows = await this.db.query<any[]>(
      `SELECT id, erp_company_id, is_active FROM crm_teams WHERE id = ? LIMIT 1`,
      [teamId],
    );
    const team = rows?.[0];
    if (!team || !team.is_active) throw new BadRequestException('Team not found.');

    if (user.role === 'SUPER_ADMIN') return team;

    const callerDiv = Number(user.erp_company_id ?? 3);
    if (Number(team.erp_company_id) !== callerDiv) {
      throw new ForbiddenException('Cannot access or modify teams in another division.');
    }
    if (user.role === 'DIVISION_ADMIN') return team;

    if (requireAdmin || user.role !== 'MANAGER') {
      throw new ForbiddenException('Insufficient permissions for team management.');
    }
    if (!Array.isArray(user.teamIds) || !user.teamIds.includes(Number(teamId))) {
      throw new ForbiddenException('Managers can only manage teams they belong to.');
    }
    return team;
  }

  private async filterDivisionTeams(callerDiv: number, rawTeamIds: any[]): Promise<number[]> {
    const ids = Array.from(
      new Set((rawTeamIds || []).map(Number).filter((n) => Number.isFinite(n) && n > 0)),
    );
    if (ids.length === 0) return [];
    const rows = await this.db.query<any[]>(
      `SELECT id, erp_company_id FROM crm_teams WHERE is_active = 1 AND id IN (${ids.map(() => '?').join(',')})`,
      ids,
    );
    for (const r of rows) {
      if (Number(r.erp_company_id) !== callerDiv) {
        throw new ForbiddenException('Cannot assign users to teams from another division.');
      }
    }
    return rows.map((r) => Number(r.id));
  }

  async createTeam(user: CrmAuthUser, body: { name: string; erp_company_id: number; region?: string }) {
    const name = String(body?.name || '').trim();
    if (!name) throw new BadRequestException('Team name is required.');
    const erpCompanyId =
      user.role === 'SUPER_ADMIN'
        ? Number(body?.erp_company_id || 3)
        : Number(user.erp_company_id ?? 3);
    const res = await this.db.execute(
      `INSERT INTO crm_teams (name, erp_company_id, region) VALUES (?, ?, ?)`,
      [name, erpCompanyId, body?.region || null],
    );
    return { id: Number(res.insertId), name };
  }

  async updateTeam(
    user: CrmAuthUser,
    id: number,
    body: { name?: string; erp_company_id?: number; region?: string },
  ) {
    await this.assertTeamAccess(user, id, true);
    const fields: string[] = [];
    const params: any[] = [];
    if (body.name !== undefined) {
      const n = String(body.name || '').trim();
      if (!n) throw new BadRequestException('Team name cannot be empty.');
      fields.push('name = ?');
      params.push(n);
    }
    if (body.erp_company_id !== undefined) {
      if (
        user.role !== 'SUPER_ADMIN' &&
        Number(body.erp_company_id) !== Number(user.erp_company_id ?? 3)
      ) {
        throw new ForbiddenException('Cannot move a team to another division.');
      }
      fields.push('erp_company_id = ?');
      params.push(Number(body.erp_company_id));
    }
    if (body.region !== undefined) {
      fields.push('region = ?');
      params.push(body.region || null);
    }
    if (fields.length > 0) {
      params.push(id);
      await this.db.execute(`UPDATE crm_teams SET ${fields.join(', ')} WHERE id = ?`, params);
    }
    return { ok: true, id };
  }

  async softDeleteTeam(user: CrmAuthUser, id: number) {
    await this.assertTeamAccess(user, id, true);
    await this.db.execute(`UPDATE crm_teams SET is_active = 0 WHERE id = ?`, [id]);
    return { ok: true, id };
  }

  async getTeamMembers(user: CrmAuthUser, teamId: number) {
    await this.assertTeamAccess(user, teamId, false);
    return this.db.query(
      `SELECT u.id, u.full_name, u.email, u.role, tm.team_role
       FROM crm_team_members tm
       INNER JOIN crm_users u ON u.id = tm.user_id
       WHERE tm.team_id = ? AND u.is_active = 1
       ORDER BY u.full_name ASC`,
      [teamId],
    );
  }

  async addTeamMember(
    user: CrmAuthUser,
    teamId: number,
    userId: number,
    teamRole: 'LEAD' | 'MEMBER' = 'MEMBER',
  ) {
    const team = await this.assertTeamAccess(user, teamId, false);
    const targetRows = await this.db.query<any[]>(
      `SELECT id, role, erp_company_id FROM crm_users WHERE id = ? LIMIT 1`,
      [userId],
    );
    const target = targetRows?.[0];
    if (!target) throw new BadRequestException('User not found.');

    if (user.role !== 'SUPER_ADMIN') {
      if (Number(target.erp_company_id) !== Number(team.erp_company_id)) {
        throw new ForbiddenException('Cannot add a user from another division to this team.');
      }
      if (
        user.role === 'MANAGER' &&
        (target.role === 'SUPER_ADMIN' || target.role === 'DIVISION_ADMIN')
      ) {
        throw new ForbiddenException('Managers cannot modify admin team memberships.');
      }
    }

    await this.db.execute(
      `INSERT INTO crm_team_members (team_id, user_id, team_role) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE team_role = VALUES(team_role)`,
      [teamId, userId, teamRole],
    );
    return { ok: true };
  }

  async removeTeamMember(user: CrmAuthUser, teamId: number, userId: number) {
    await this.assertTeamAccess(user, teamId, false);
    if (user.role !== 'SUPER_ADMIN') {
      const targetRows = await this.db.query<any[]>(
        `SELECT id, role, erp_company_id FROM crm_users WHERE id = ? LIMIT 1`,
        [userId],
      );
      const target = targetRows?.[0];
      if (target && Number(target.erp_company_id) !== Number(user.erp_company_id ?? 3)) {
        throw new ForbiddenException('Cannot modify users in another division.');
      }
      if (
        user.role === 'MANAGER' &&
        target &&
        (target.role === 'SUPER_ADMIN' || target.role === 'DIVISION_ADMIN')
      ) {
        throw new ForbiddenException('Managers cannot remove admins from a team.');
      }
    }
    await this.db.execute(`DELETE FROM crm_team_members WHERE team_id = ? AND user_id = ?`, [
      teamId,
      userId,
    ]);
    return { ok: true };
  }

  async getUsers(user: CrmAuthUser) {
    const where =
      user.role === 'SUPER_ADMIN'
        ? ''
        : `WHERE u.erp_company_id = ${Number(user.erp_company_id ?? 3)}`;
    return this.db.query<any[]>(
      `SELECT u.id, u.email, u.full_name, u.role, u.erp_company_id, u.erp_user_id, u.auth_provider,
              u.managed_regions, u.managed_countries, u.permissions_json, u.is_active,
              u.failed_login_attempts, u.locked_until, u.must_change_password, u.password_changed_at,
              u.last_login_at,
              GROUP_CONCAT(t.id ORDER BY t.name SEPARATOR ',') AS team_ids,
              GROUP_CONCAT(t.name ORDER BY t.name SEPARATOR ', ') AS team_names
       FROM crm_users u
       LEFT JOIN crm_team_members tm ON tm.user_id = u.id
       LEFT JOIN crm_teams t ON t.id = tm.team_id AND t.is_active = 1
       ${where}
       GROUP BY u.id
       ORDER BY u.full_name ASC`,
    ).then((rows) =>
      rows.map((r) => ({
        ...r,
        permissions: parseUserPermissions(r.role, r.permissions_json),
      })),
    );
  }

  async inviteUser(caller: CrmAuthUser, body: any) {
    const email = String(body?.email || '').trim().toLowerCase();
    const fullName = String(body?.full_name || '').trim();
    if (!email || !fullName) throw new BadRequestException('Email and full name are required.');

    const role = String(body?.role || 'REP').toUpperCase();
    if (!['SUPER_ADMIN', 'DIVISION_ADMIN', 'MANAGER', 'REP'].includes(role)) {
      throw new BadRequestException('Invalid role.');
    }
    if (caller.role !== 'SUPER_ADMIN') {
      if (role === 'SUPER_ADMIN' || role === 'DIVISION_ADMIN') {
        throw new ForbiddenException('Only Super Admins can create Admin accounts.');
      }
    }

    const erpCompanyId =
      caller.role === 'SUPER_ADMIN'
        ? role === 'SUPER_ADMIN' && (body?.erp_company_id === null || body?.erp_company_id === '')
          ? null
          : Number(body?.erp_company_id || 3)
        : Number(caller.erp_company_id ?? 3);

    const rawTeamIds: number[] = Array.isArray(body?.team_ids) ? body.team_ids : [];
    const teamIds =
      caller.role === 'SUPER_ADMIN'
        ? rawTeamIds.map(Number).filter((n) => Number.isFinite(n) && n > 0)
        : await this.filterDivisionTeams(Number(caller.erp_company_id ?? 3), rawTeamIds);

    const authProvider = String(
      body?.auth_provider || (email.endsWith('@earthfoam.com') ? 'GOOGLE' : 'PASSWORD'),
    ).toUpperCase();
    const policy = await getSecurityPolicy(this.db);
    let tempPassword: string | null = null;
    let passwordHash: string | null = null;
    if (authProvider !== 'GOOGLE') {
      tempPassword = generatePolicyCompliantTempPassword(policy);
      validatePasswordAgainstPolicy(tempPassword, policy);
      passwordHash = await bcrypt.hash(tempPassword, 10);
    }
    const permissionsJson =
      role !== 'SUPER_ADMIN' && role !== 'DIVISION_ADMIN' && body?.permissions
        ? JSON.stringify(parseUserPermissions(role, JSON.stringify(body.permissions)))
        : null;

    const res = await this.db.execute(
      `INSERT INTO crm_users
        (email, full_name, role, erp_company_id, erp_user_id, auth_provider, password_hash, password_changed_at, must_change_password, managed_regions, managed_countries, permissions_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        email,
        fullName,
        role,
        erpCompanyId,
        body?.erp_user_id ? Number(body?.erp_user_id) : null,
        authProvider,
        passwordHash,
        passwordHash ? new Date() : null,
        passwordHash ? 1 : 0,
        body?.managed_regions || null,
        body?.managed_countries || null,
        permissionsJson,
      ],
    );
    const userId = Number(res.insertId);
    if (passwordHash) {
      await recordPasswordHistory(this.db, userId, passwordHash);
    }
    for (const tid of teamIds) {
      await this.db.execute(
        `INSERT IGNORE INTO crm_team_members (team_id, user_id, team_role) VALUES (?, ?, ?)`,
        [Number(tid), userId, role === 'MANAGER' ? 'LEAD' : 'MEMBER'],
      );
    }

    const frontendUrl = this.config.get<string>('FRONTEND_URL', 'https://sales.earthfoam.lk');
    const loginUrl = `${frontendUrl.replace(/\/$/, '')}/login`;
    const mailPayload =
      authProvider === 'GOOGLE' || !tempPassword
        ? buildGoogleInviteEmail({ fullName, email, loginUrl })
        : buildPasswordInviteEmail({ fullName, email, tempPassword, loginUrl, isReset: false });
    const mailResult = await sendSystemEmail(this.config, { to: email, ...mailPayload });

    await logSecurityEvent(this.db, {
      eventType: 'USER_CREATED',
      severity: role === 'SUPER_ADMIN' || role === 'DIVISION_ADMIN' ? 'CRITICAL' : 'INFO',
      actorUserId: caller.id,
      actorEmail: caller.email,
      targetType: 'USER',
      targetId: userId,
      targetLabel: email,
      details: {
        role,
        erp_company_id: erpCompanyId,
        auth_provider: authProvider,
        email_sent: mailResult.sent,
      },
    });
    return {
      id: userId,
      email,
      full_name: fullName,
      auth_provider: authProvider,
      email_sent: mailResult.sent,
      email_error: mailResult.error || null,
    };
  }

  private async assertCanManageTargetUser(caller: CrmAuthUser, id: number) {
    const existingRows = await this.db.query<any[]>(
      `SELECT id, email, full_name, role, erp_company_id, auth_provider, password_hash, is_active, last_login_at
       FROM crm_users WHERE id = ? LIMIT 1`,
      [id],
    );
    const target = existingRows?.[0];
    if (!target) throw new BadRequestException('User not found.');
    const callerDiv = Number(caller.erp_company_id ?? 3);
    if (caller.role !== 'SUPER_ADMIN') {
      if (target.role === 'SUPER_ADMIN') {
        throw new ForbiddenException('Only Super Admins can modify Super Admin accounts.');
      }
      if (Number(target.erp_company_id) !== callerDiv) {
        throw new ForbiddenException('Cannot modify users in another division.');
      }
      if (target.role === 'DIVISION_ADMIN' && Number(target.id) !== Number(caller.id)) {
        throw new ForbiddenException('Cannot modify another Division Admin account.');
      }
    }
    return target;
  }

  async resendUserInvite(caller: CrmAuthUser, id: number) {
    const target = await this.assertCanManageTargetUser(caller, id);
    const frontendUrl = this.config.get<string>('FRONTEND_URL', 'https://sales.earthfoam.lk');
    const loginUrl = `${frontendUrl.replace(/\/$/, '')}/login`;

    let mailPayload: { subject: string; text: string; html: string };
    let tempReset = false;

    if (target.auth_provider === 'GOOGLE') {
      mailPayload = buildGoogleInviteEmail({
        fullName: target.full_name,
        email: target.email,
        loginUrl,
      });
    } else if (!target.last_login_at) {
      // Never logged in yet — issue a fresh temp password and force change on first login
      const policy = await getSecurityPolicy(this.db);
      const tempPassword = generatePolicyCompliantTempPassword(policy);
      validatePasswordAgainstPolicy(tempPassword, policy);
      await assertPasswordNotReused(
        this.db,
        id,
        tempPassword,
        target.password_hash,
        policy.password_history_count,
      );
      const hash = await bcrypt.hash(tempPassword, 10);
      await this.db.execute(
        `UPDATE crm_users
         SET password_hash = ?, password_changed_at = NOW(), must_change_password = 1,
             failed_login_attempts = 0, locked_until = NULL
         WHERE id = ?`,
        [hash, id],
      );
      await recordPasswordHistory(this.db, id, hash);
      tempReset = true;
      mailPayload = buildPasswordInviteEmail({
        fullName: target.full_name,
        email: target.email,
        tempPassword,
        loginUrl,
        isReset: false,
      });
    } else {
      mailPayload = buildGoogleInviteEmail({
        fullName: target.full_name,
        email: target.email,
        loginUrl,
      });
    }

    const mailResult = await sendSystemEmail(this.config, { to: target.email, ...mailPayload });
    await logSecurityEvent(this.db, {
      eventType: 'USER_INVITE_RESENT',
      severity: 'INFO',
      actorUserId: caller.id,
      actorEmail: caller.email,
      targetType: 'USER',
      targetId: id,
      targetLabel: target.email,
      details: { temp_password_regenerated: tempReset, email_sent: mailResult.sent },
    });
    if (!mailResult.sent) {
      throw new BadRequestException(mailResult.error || 'Failed to send invite email.');
    }
    return { ok: true, email: target.email, temp_password_regenerated: tempReset };
  }

  async resetUserPassword(caller: CrmAuthUser, id: number) {
    const target = await this.assertCanManageTargetUser(caller, id);
    if (target.auth_provider === 'GOOGLE') {
      throw new BadRequestException(
        'This account uses Google Sign-In only. No CRM password to reset.',
      );
    }

    const policy = await getSecurityPolicy(this.db);
    const tempPassword = generatePolicyCompliantTempPassword(policy);
    validatePasswordAgainstPolicy(tempPassword, policy);
    await assertPasswordNotReused(
      this.db,
      id,
      tempPassword,
      target.password_hash,
      policy.password_history_count,
    );
    const hash = await bcrypt.hash(tempPassword, 10);

    await this.db.execute(
      `UPDATE crm_users
       SET password_hash = ?, password_changed_at = NOW(), must_change_password = 1,
           failed_login_attempts = 0, locked_until = NULL
       WHERE id = ?`,
      [hash, id],
    );
    await recordPasswordHistory(this.db, id, hash);

    const frontendUrl = this.config.get<string>('FRONTEND_URL', 'https://sales.earthfoam.lk');
    const loginUrl = `${frontendUrl.replace(/\/$/, '')}/login`;
    const mailPayload = buildPasswordInviteEmail({
      fullName: target.full_name,
      email: target.email,
      tempPassword,
      loginUrl,
      isReset: true,
    });
    const mailResult = await sendSystemEmail(this.config, { to: target.email, ...mailPayload });

    await logSecurityEvent(this.db, {
      eventType: 'USER_PASSWORD_RESET',
      severity: 'WARNING',
      actorUserId: caller.id,
      actorEmail: caller.email,
      targetType: 'USER',
      targetId: id,
      targetLabel: target.email,
      details: { email_sent: mailResult.sent },
    });

    if (!mailResult.sent) {
      throw new BadRequestException(
        mailResult.error || 'Password was reset, but sending email failed.',
      );
    }
    return { ok: true, email: target.email };
  }

  async updateUser(caller: CrmAuthUser, id: number, body: any) {
    const existingRows = await this.db.query<any[]>(
      `SELECT id, email, role, erp_company_id, password_hash, is_active FROM crm_users WHERE id = ? LIMIT 1`,
      [id],
    );
    const target = existingRows?.[0];
    if (!target) throw new BadRequestException('User not found.');

    const nextRole =
      body.role !== undefined ? String(body.role || '').trim().toUpperCase() : undefined;
    if (
      nextRole !== undefined &&
      !['SUPER_ADMIN', 'DIVISION_ADMIN', 'MANAGER', 'REP'].includes(nextRole)
    ) {
      throw new BadRequestException('Invalid role.');
    }

    const callerDiv = Number(caller.erp_company_id ?? 3);
    if (caller.role !== 'SUPER_ADMIN') {
      if (target.role === 'SUPER_ADMIN') {
        throw new ForbiddenException('Only Super Admins can modify Super Admin accounts.');
      }
      if (Number(target.erp_company_id) !== callerDiv) {
        throw new ForbiddenException('Cannot modify users in another division.');
      }
      if (target.role === 'DIVISION_ADMIN' && Number(target.id) !== Number(caller.id)) {
        throw new ForbiddenException('Cannot modify another Division Admin account.');
      }
      if (nextRole !== undefined) {
        if (nextRole === 'SUPER_ADMIN') {
          throw new ForbiddenException('Cannot grant Super Admin role.');
        }
        if (Number(target.id) === Number(caller.id) && nextRole !== target.role) {
          throw new ForbiddenException('Cannot change your own role.');
        }
        if (nextRole === 'DIVISION_ADMIN' && target.role !== 'DIVISION_ADMIN') {
          throw new ForbiddenException('Only Super Admins can promote users to Division Admin.');
        }
      }
      if (
        body.erp_company_id !== undefined &&
        Number(body.erp_company_id) !== callerDiv
      ) {
        throw new ForbiddenException('Cannot move a user to another division.');
      }
      if (body.is_active !== undefined && Number(target.id) === Number(caller.id) && !body.is_active) {
        throw new ForbiddenException('Cannot deactivate your own account.');
      }
    }

    const fields: string[] = [];
    const params: any[] = [];
    if (body.email !== undefined) {
      const nextEmail = String(body.email || '').trim().toLowerCase();
      if (!nextEmail || !nextEmail.includes('@')) {
        throw new BadRequestException('Valid email address is required.');
      }
      const dup = await this.db.query<any[]>(
        `SELECT id FROM crm_users WHERE LOWER(email) = ? AND id <> ? LIMIT 1`,
        [nextEmail, id],
      );
      if (dup?.[0]) {
        throw new BadRequestException('Another user already uses this email address.');
      }
      fields.push('email = ?');
      params.push(nextEmail);
    }
    if (body.new_password !== undefined && String(body.new_password).trim() !== '') {
      const rawPwd = String(body.new_password).trim();
      const policy = await getSecurityPolicy(this.db);
      validatePasswordAgainstPolicy(rawPwd, policy);
      await assertPasswordNotReused(
        this.db,
        id,
        rawPwd,
        target.password_hash,
        policy.password_history_count,
      );
      const hash = await bcrypt.hash(rawPwd, 10);
      fields.push(
        'password_hash = ?',
        'password_changed_at = NOW()',
        'must_change_password = 0',
        'failed_login_attempts = 0',
        'locked_until = NULL',
      );
      params.push(hash);
      await recordPasswordHistory(this.db, id, hash);
      await logSecurityEvent(this.db, {
        eventType: 'USER_PASSWORD_RESET',
        severity: 'WARNING',
        actorUserId: caller.id,
        actorEmail: caller.email,
        targetType: 'USER',
        targetId: id,
        targetLabel: target.email,
      });
    }
    for (const col of ['full_name', 'auth_provider', 'managed_regions', 'managed_countries']) {
      if (body[col] !== undefined) {
        fields.push(`${col} = ?`);
        params.push(body[col] === '' ? null : body[col]);
      }
    }
    if (nextRole !== undefined) {
      fields.push('role = ?');
      params.push(nextRole);
      if (nextRole !== target.role) {
        await logSecurityEvent(this.db, {
          eventType: 'USER_ROLE_CHANGED',
          severity: 'CRITICAL',
          actorUserId: caller.id,
          actorEmail: caller.email,
          targetType: 'USER',
          targetId: id,
          targetLabel: target.email,
          details: { from: target.role, to: nextRole },
        });
      }
    }
    if (body.erp_company_id !== undefined) {
      fields.push('erp_company_id = ?');
      params.push(body.erp_company_id === null || body.erp_company_id === '' ? null : Number(body.erp_company_id));
    }
    if (body.is_active !== undefined) {
      fields.push('is_active = ?');
      params.push(body.is_active ? 1 : 0);
      if (Boolean(body.is_active) !== Boolean(target.is_active)) {
        await logSecurityEvent(this.db, {
          eventType: body.is_active ? 'USER_REACTIVATED' : 'USER_DEACTIVATED',
          severity: 'WARNING',
          actorUserId: caller.id,
          actorEmail: caller.email,
          targetType: 'USER',
          targetId: id,
          targetLabel: target.email,
        });
      }
    }
    const effectiveRole = nextRole || String(target.role || 'REP').toUpperCase();
    if (body.permissions !== undefined) {
      fields.push('permissions_json = ?');
      params.push(
        effectiveRole === 'SUPER_ADMIN' || effectiveRole === 'DIVISION_ADMIN'
          ? null
          : JSON.stringify(parseUserPermissions(effectiveRole, JSON.stringify(body.permissions))),
      );
      await logSecurityEvent(this.db, {
        eventType: 'USER_PERMISSIONS_CHANGED',
        severity: 'WARNING',
        actorUserId: caller.id,
        actorEmail: caller.email,
        targetType: 'USER',
        targetId: id,
        targetLabel: target.email,
        details: { permissions: body.permissions },
      });
    }
    if (fields.length > 0) {
      params.push(id);
      await this.db.execute(`UPDATE crm_users SET ${fields.join(', ')} WHERE id = ?`, params);
    }
    if (Array.isArray(body.team_ids)) {
      const validTeamIds =
        caller.role === 'SUPER_ADMIN'
          ? body.team_ids.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
          : await this.filterDivisionTeams(callerDiv, body.team_ids);
      await this.db.execute(`DELETE FROM crm_team_members WHERE user_id = ?`, [id]);
      const memberRole = effectiveRole === 'MANAGER' ? 'LEAD' : 'MEMBER';
      for (const tid of validTeamIds) {
        await this.db.execute(
          `INSERT IGNORE INTO crm_team_members (team_id, user_id, team_role) VALUES (?, ?, ?)`,
          [Number(tid), id, memberRole],
        );
      }
    }
    return { ok: true, id };
  }

  async getUserAccessibleCompanies(caller: CrmAuthUser, targetUserId: number) {
    const rows = await this.db.query<any[]>(
      `SELECT id, email, full_name, role, erp_company_id, erp_user_id, managed_regions, managed_countries, permissions_json
       FROM crm_users WHERE id = ? LIMIT 1`,
      [targetUserId],
    );
    const u = rows?.[0];
    if (!u) throw new BadRequestException('User not found.');

    const teamRows = await this.db.query<any[]>(
      `SELECT t.id, t.name FROM crm_team_members tm
       INNER JOIN crm_teams t ON t.id = tm.team_id AND t.is_active = 1
       WHERE tm.user_id = ?`,
      [targetUserId],
    );
    const teamIds = teamRows.map((t) => Number(t.id));

    if (caller.role === 'DIVISION_ADMIN') {
      if (u.role === 'SUPER_ADMIN' || Number(u.erp_company_id) !== Number(caller.erp_company_id ?? 3)) {
        throw new ForbiddenException('Cannot inspect users outside your division.');
      }
    } else if (caller.role === 'MANAGER') {
      const sameDiv = Number(u.erp_company_id) === Number(caller.erp_company_id ?? 3);
      const sharesTeam = teamIds.some((tid) => (caller.teamIds || []).includes(tid));
      if (
        Number(targetUserId) !== Number(caller.id) &&
        (!sameDiv || !sharesTeam || u.role === 'SUPER_ADMIN' || u.role === 'DIVISION_ADMIN')
      ) {
        throw new ForbiddenException('Managers can only inspect accessible companies for their team members.');
      }
    } else if (caller.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Insufficient permissions.');
    }
    const teamNameMap = new Map(teamRows.map((t) => [Number(t.id), String(t.name)]));
    const managedRegions = splitCsv(u.managed_regions);
    const managedCountries = splitCsv(u.managed_countries);

    const authUser: CrmAuthUser = {
      id: Number(u.id),
      email: u.email,
      full_name: u.full_name,
      role: u.role,
      erp_company_id: u.erp_company_id !== null ? Number(u.erp_company_id) : null,
      erp_user_id: u.erp_user_id !== null ? Number(u.erp_user_id) : null,
      managed_regions: u.managed_regions,
      managed_countries: u.managed_countries,
      teamIds,
      permissions: parseUserPermissions(u.role, u.permissions_json),
    };

    const vis = buildCompanyVisibilityWhere(authUser, 'c', null);
    const companies = await this.db.query<any[]>(
      `SELECT c.id, c.name, c.country, c.region, c.customer_type, c.erp_company_id,
              c.visibility, c.created_by, c.sales_person_id, c.account_holder_id, c.team_id,
              t.name AS team_name
       FROM crm_companies c
       LEFT JOIN crm_teams t ON t.id = c.team_id
       WHERE ${vis.sql}
       ORDER BY c.name ASC
       LIMIT 2000`,
      vis.params,
    );

    const accessRows =
      companies.length > 0
        ? await this.db.query<any[]>(
            `SELECT company_id, team_id, user_id FROM crm_company_access
             WHERE company_id IN (${companies.map(() => '?').join(',')})`,
            companies.map((c) => Number(c.id)),
          )
        : [];

    const accessMap = new Map<number, any[]>();
    for (const a of accessRows) {
      const cid = Number(a.company_id);
      if (!accessMap.has(cid)) accessMap.set(cid, []);
      accessMap.get(cid)!.push(a);
    }

    const enriched = companies.map((c) => {
      const reasons: string[] = [];
      if (authUser.role === 'SUPER_ADMIN') reasons.push('Super Admin');
      else if (authUser.role === 'DIVISION_ADMIN') {
        reasons.push(
          authUser.erp_company_id === 7 ? 'Division Admin (Retail)' : 'Division Admin (Export)',
        );
      } else {
        if (c.visibility === 'ALL') reasons.push('Everyone');
        if (Number(c.sales_person_id) === authUser.id) reasons.push('Sales Person');
        if (Number(c.account_holder_id) === authUser.id) reasons.push('Account Holder');
        if (Number(c.created_by) === authUser.id) reasons.push('Creator');
        if (c.team_id && teamIds.includes(Number(c.team_id))) {
          reasons.push(`Team: ${c.team_name || teamNameMap.get(Number(c.team_id)) || c.team_id}`);
        }
        for (const a of accessMap.get(Number(c.id)) || []) {
          if (Number(a.user_id) === authUser.id) reasons.push('Individual Share');
          if (a.team_id && teamIds.includes(Number(a.team_id))) {
            reasons.push(`Shared Team: ${teamNameMap.get(Number(a.team_id)) || a.team_id}`);
          }
        }
        if (c.region && managedRegions.includes(c.region)) {
          reasons.push(`Managed Region (${c.region})`);
        }
        if (c.country && managedCountries.includes(c.country)) {
          reasons.push(`Managed Country (${c.country})`);
        }
      }
      return {
        id: Number(c.id),
        name: c.name,
        country: c.country,
        region: c.region,
        customer_type: c.customer_type,
        erp_company_id: Number(c.erp_company_id),
        access_reasons: Array.from(new Set(reasons)),
      };
    });

    return {
      user: {
        id: Number(u.id),
        full_name: u.full_name,
        email: u.email,
        role: u.role,
        erp_company_id: authUser.erp_company_id,
        teams: teamRows,
        managed_regions: managedRegions,
        managed_countries: managedCountries,
      },
      total_accessible: enriched.length,
      companies: enriched,
    };
  }

  async globalSearch(user: CrmAuthUser, rawQuery: string) {
    const q = String(rawQuery || '').trim();
    if (!q) return { companies: [], contacts: [], opportunities: [], emails: [], places: [] };
    const like = `%${q}%`;
    const compVis = buildCompanyVisibilityWhere(user, 'c', null);
    const oppVis = buildOpportunityVisibilityWhere(user, 'o', 'c', null);

    const [companies, contacts, opportunities, emails, countries, regions] = await Promise.all([
      this.db.query(
        `SELECT c.id, c.name, c.account_kind, c.city, c.country, c.region, c.customer_type, c.erp_customer_code
         FROM crm_companies c
         WHERE ${compVis.sql}
           AND (c.name LIKE ? OR c.city LIKE ? OR c.district LIKE ? OR c.province LIKE ? OR c.customer_category LIKE ? OR c.brand_name LIKE ? OR c.country LIKE ? OR c.region LIKE ? OR c.erp_customer_code LIKE ? OR c.email_domains LIKE ?)
         ORDER BY c.name ASC LIMIT 6`,
        [...compVis.params, like, like, like, like, like, like, like, like, like, like],
      ),
      this.db.query(
        `SELECT ct.id, ct.full_name, ct.email, ct.phone, ct.whatsapp_number, ct.company_id, c.name AS company_name
         FROM crm_contacts ct
         LEFT JOIN crm_companies c ON c.id = ct.company_id AND c.deleted_at IS NULL
         WHERE ct.deleted_at IS NULL AND (ct.company_id IS NULL OR (${compVis.sql}))
           AND (ct.full_name LIKE ? OR ct.email LIKE ? OR ct.phone LIKE ? OR ct.whatsapp_number LIKE ?)
         ORDER BY ct.full_name ASC LIMIT 6`,
        [...compVis.params, like, like, like, like],
      ),
      this.db.query(
        `SELECT o.id, o.title, o.amount, o.currency, o.amount_usd, o.win_probability, c.name AS company_name, s.stage_name
         FROM crm_opportunities o
         LEFT JOIN crm_companies c ON c.id = o.company_id
         LEFT JOIN crm_pipeline_stages s ON s.id = o.stage_id
         WHERE ${oppVis.sql} AND (o.title LIKE ? OR c.name LIKE ? OR s.stage_name LIKE ?)
         ORDER BY o.id DESC LIMIT 6`,
        [...oppVis.params, like, like, like],
      ),
      this.db.query(
        `SELECT e.id, e.company_id, e.subject, e.from_email, e.sent_at, c.name AS company_name
         FROM crm_emails e
         INNER JOIN crm_companies c ON c.id = e.company_id
         WHERE ${compVis.sql} AND ${emailPrivacySql(user, 'e')}
           AND (e.subject LIKE ? OR e.snippet LIKE ? OR e.from_email LIKE ? OR c.name LIKE ?)
         ORDER BY e.sent_at DESC LIMIT 5`,
        [...compVis.params, like, like, like, like],
      ),
      this.db.query<any[]>(
        `SELECT c.country AS label, c.region AS sub, COUNT(*) AS count
         FROM crm_companies c
         WHERE ${compVis.sql} AND c.country IS NOT NULL AND c.country <> '' AND c.country LIKE ?
         GROUP BY c.country, c.region
         ORDER BY count DESC LIMIT 4`,
        [...compVis.params, like],
      ),
      this.db.query<any[]>(
        `SELECT c.region AS label, COUNT(*) AS count
         FROM crm_companies c
         WHERE ${compVis.sql} AND c.region IS NOT NULL AND c.region <> '' AND c.region LIKE ?
         GROUP BY c.region
         ORDER BY count DESC LIMIT 3`,
        [...compVis.params, like],
      ),
    ]);

    const places = [
      ...regions.map((r) => ({ kind: 'region', label: r.label, sub: 'Region', count: Number(r.count || 0) })),
      ...countries.map((c) => ({ kind: 'country', label: c.label, sub: c.sub || 'Country', count: Number(c.count || 0) })),
    ];

    return { companies, contacts, opportunities, emails, places };
  }

  async getViewPrefs(userId: number, screenKey: string) {
    const rows = await this.db.query<any[]>(
      `SELECT * FROM crm_user_view_prefs WHERE user_id = ? AND screen_key = ? AND is_default = 1 LIMIT 1`,
      [userId, screenKey],
    );
    return rows?.[0] || null;
  }

  async saveViewPrefs(userId: number, screenKey: string, body: any) {
    await this.db.execute(
      `INSERT INTO crm_user_view_prefs (user_id, screen_key, view_name, is_default, column_order, hidden_columns, density, view_mode)
       VALUES (?, ?, 'default', 1, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         column_order = VALUES(column_order),
         hidden_columns = VALUES(hidden_columns),
         density = VALUES(density),
         view_mode = VALUES(view_mode)`,
      [
        userId,
        screenKey,
        body?.column_order || null,
        body?.hidden_columns || null,
        body?.density || 'comfortable',
        body?.view_mode || 'table',
      ],
    );
    return { ok: true };
  }

  async createActivity(user: CrmAuthUser, body: any) {
    const allowedTypes = new Set(['NOTE', 'CALL', 'MEETING', 'TASK']);
    const actType = String(body?.activity_type || 'NOTE').toUpperCase();
    if (!allowedTypes.has(actType)) {
      throw new BadRequestException('Invalid activity type.');
    }

    const companyId = body?.company_id ? Number(body.company_id) : null;
    const opportunityId = body?.opportunity_id ? Number(body.opportunity_id) : null;

    if (companyId) {
      const compVis = buildCompanyVisibilityWhere(user, 'c', null);
      const compRows = await this.db.query<any[]>(
        `SELECT c.id FROM crm_companies c WHERE c.id = ? AND ${compVis.sql} LIMIT 1`,
        [companyId, ...compVis.params],
      );
      if (!compRows?.[0]) {
        throw new ForbiddenException('You do not have access to this company.');
      }
    }

    if (opportunityId) {
      const oppVis = buildOpportunityVisibilityWhere(user, 'o', 'c', null);
      const oppRows = await this.db.query<any[]>(
        `SELECT o.id FROM crm_opportunities o LEFT JOIN crm_companies c ON c.id = o.company_id WHERE o.id = ? AND ${oppVis.sql} LIMIT 1`,
        [opportunityId, ...oppVis.params],
      );
      if (!oppRows?.[0]) {
        throw new ForbiddenException('You do not have access to this opportunity.');
      }
    }

    const res = await this.db.execute(
      `INSERT INTO crm_activities (company_id, contact_id, opportunity_id, activity_type, subject, body, due_at, assigned_to, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        companyId,
        body?.contact_id ? Number(body.contact_id) : null,
        opportunityId,
        actType,
        body?.subject || null,
        body?.body || null,
        body?.due_at || null,
        body?.assigned_to ? Number(body.assigned_to) : user.id,
        user.id,
      ],
    );
    return { id: Number(res.insertId) };
  }

  private async canManageActivity(
    user: CrmAuthUser,
    row: {
      created_by?: number | null;
      assigned_to?: number | null;
      company_erp_id?: number | null;
    },
  ): Promise<boolean> {
    if (user.role === 'SUPER_ADMIN') return true;
    if (user.role === 'DIVISION_ADMIN') {
      return (
        row.company_erp_id == null ||
        Number(row.company_erp_id) === Number(user.erp_company_id ?? 3)
      );
    }
    if (
      Number(row.created_by) === Number(user.id) ||
      Number(row.assigned_to) === Number(user.id)
    ) {
      return true;
    }
    if (user.role === 'MANAGER' && Array.isArray(user.teamIds) && user.teamIds.length > 0) {
      const teamIds = user.teamIds.map(Number).filter((n) => Number.isFinite(n) && n > 0);
      const userIds = [row.assigned_to, row.created_by]
        .map(Number)
        .filter((n) => Number.isFinite(n) && n > 0);
      if (teamIds.length > 0 && userIds.length > 0) {
        const tmRows = await this.db.query<any[]>(
          `SELECT 1 FROM crm_team_members
           WHERE team_id IN (${teamIds.map(() => '?').join(',')})
             AND user_id IN (${userIds.map(() => '?').join(',')})
           LIMIT 1`,
          [...teamIds, ...userIds],
        );
        return Boolean(tmRows?.[0]);
      }
    }
    return false;
  }

  async updateActivityNote(user: CrmAuthUser, id: number, noteBody?: string | null) {
    const rows = await this.db.query<any[]>(
      `SELECT a.id, a.created_by, a.assigned_to, c.erp_company_id AS company_erp_id
       FROM crm_activities a
       LEFT JOIN crm_companies c ON c.id = a.company_id
       WHERE a.id = ?
       LIMIT 1`,
      [id],
    );
    if (!rows?.[0]) throw new BadRequestException('Activity not found.');
    if (!(await this.canManageActivity(user, rows[0]))) {
      throw new ForbiddenException('You do not have permission to edit this activity.');
    }
    const cleaned = String(noteBody ?? '').trim() || null;
    await this.db.execute(`UPDATE crm_activities SET body = ? WHERE id = ?`, [cleaned, id]);
    return { id, body: cleaned };
  }

  getTasks(user: CrmAuthUser) {
    let whereUser = '';
    const params: any[] = [];

    if (user.role === 'SUPER_ADMIN') {
      whereUser = '';
    } else if (user.role === 'DIVISION_ADMIN') {
      const divId = Number(user.erp_company_id ?? 3);
      whereUser = `AND (c.erp_company_id = ? OR (c.id IS NULL AND u.erp_company_id = ?))`;
      params.push(divId, divId);
    } else if (user.role === 'MANAGER' && Array.isArray(user.teamIds) && user.teamIds.length > 0) {
      const teamIds = user.teamIds.map(Number).filter((n) => Number.isFinite(n) && n > 0);
      if (teamIds.length > 0) {
        const placeholders = teamIds.map(() => '?').join(',');
        whereUser = `AND (a.assigned_to = ? OR a.created_by = ? OR EXISTS (
          SELECT 1 FROM crm_team_members tm
          WHERE tm.team_id IN (${placeholders})
            AND tm.user_id IN (a.assigned_to, a.created_by)
        ))`;
        params.push(user.id, user.id, ...teamIds);
      } else {
        whereUser = `AND (a.assigned_to = ? OR a.created_by = ?)`;
        params.push(user.id, user.id);
      }
    } else {
      whereUser = `AND (a.assigned_to = ? OR a.created_by = ?)`;
      params.push(user.id, user.id);
    }

    return this.db.query(
      `SELECT
        a.*,
        c.name AS company_name,
        o.title AS opportunity_title,
        o.status AS opportunity_status,
        o.amount AS opportunity_amount,
        o.currency AS opportunity_currency,
        s.stage_name,
        u.full_name AS assigned_to_name,
        DATEDIFF(NOW(), COALESCE((SELECT MAX(a2.created_at) FROM crm_activities a2 WHERE a2.opportunity_id = o.id), o.updated_at, o.created_at)) AS days_idle,
        DATEDIFF(NOW(), COALESCE((SELECT MAX(a2.created_at) FROM crm_activities a2 WHERE a2.opportunity_id = o.id AND a2.activity_type = 'STAGE_CHANGE'), o.created_at)) AS days_in_stage
       FROM crm_activities a
       LEFT JOIN crm_companies c ON c.id = a.company_id
       LEFT JOIN crm_opportunities o ON o.id = a.opportunity_id
       LEFT JOIN crm_pipeline_stages s ON s.id = o.stage_id
       LEFT JOIN crm_users u ON u.id = a.assigned_to
       WHERE a.activity_type = 'TASK'
         AND (o.id IS NULL OR o.deleted_at IS NULL)
         ${whereUser}
       ORDER BY a.completed_at IS NOT NULL, a.due_at IS NULL, a.due_at ASC, a.id DESC
       LIMIT 200`,
      params,
    );
  }

  async toggleTask(user: CrmAuthUser, id: number) {
    const rows = await this.db.query<any[]>(
      `SELECT a.id, a.completed_at, a.created_by, a.assigned_to, c.erp_company_id AS company_erp_id
       FROM crm_activities a
       LEFT JOIN crm_companies c ON c.id = a.company_id
       WHERE a.id = ? AND a.activity_type = 'TASK'
       LIMIT 1`,
      [id],
    );
    if (!rows?.[0]) throw new BadRequestException('Task not found.');
    if (!(await this.canManageActivity(user, rows[0]))) {
      throw new ForbiddenException('You do not have permission to update this task.');
    }
    const next = rows[0].completed_at ? null : new Date();
    await this.db.execute(`UPDATE crm_activities SET completed_at = ? WHERE id = ?`, [next, id]);
    return { id, completed_at: next };
  }

  async getDashboardSummary(user: CrmAuthUser, division?: number | null) {
    const compVis = buildCompanyVisibilityWhere(user, 'c', division);
    const oppVis = buildOpportunityVisibilityWhere(user, 'o', 'c', division);

    const [companyStats] = await this.db.query<any[]>(
      `SELECT
        COUNT(*) AS total_companies,
        SUM(CASE WHEN c.customer_type = 'CURRENT' THEN 1 ELSE 0 END) AS current_count,
        SUM(CASE WHEN c.customer_type = 'SAMPLE' THEN 1 ELSE 0 END) AS sample_count,
        SUM(CASE WHEN c.customer_type = 'POTENTIAL' THEN 1 ELSE 0 END) AS potential_count
       FROM crm_companies c WHERE ${compVis.sql}`,
      compVis.params,
    );

    const [oppStats] = await this.db.query<any[]>(
      `SELECT
        COUNT(*) AS open_opps,
        COALESCE(SUM(o.amount_usd), 0) AS pipeline_usd,
        COALESCE(SUM(CASE WHEN o.win_probability >= 70 THEN o.amount_usd ELSE 0 END), 0) AS likely_usd,
        SUM(CASE WHEN o.win_probability >= 70 THEN 1 ELSE 0 END) AS likely_count,
        COALESCE(SUM(o.amount_usd * o.win_probability / 100), 0) AS weighted_usd
       FROM crm_opportunities o
       LEFT JOIN crm_companies c ON c.id = o.company_id
       WHERE ${oppVis.sql} AND o.status = 'OPEN'`,
      oppVis.params,
    );

    const byCountry = await this.db.query<any[]>(
      `SELECT
        c.country,
        c.region,
        mc.alpha3,
        COUNT(DISTINCT c.id) AS company_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'POTENTIAL' THEN c.id END) AS potential_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'CURRENT' THEN c.id END) AS current_count,
        COUNT(DISTINCT CASE WHEN o.status = 'OPEN' AND o.deleted_at IS NULL THEN o.id END) AS open_opp_count,
        COALESCE(SUM(CASE WHEN o.status = 'OPEN' AND o.deleted_at IS NULL THEN o.amount_usd ELSE 0 END), 0) AS open_opp_usd
       FROM crm_companies c
       LEFT JOIN crm_countries mc ON mc.country = c.country
       LEFT JOIN crm_opportunities o ON o.company_id = c.id
       WHERE ${compVis.sql} AND c.country IS NOT NULL
       GROUP BY c.country, c.region, mc.alpha3
       ORDER BY company_count DESC`,
      compVis.params,
    );

    const byRegion = await this.db.query<any[]>(
      `SELECT
        c.region,
        COUNT(DISTINCT c.id) AS company_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'CURRENT' THEN c.id END) AS current_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'SAMPLE' THEN c.id END) AS sample_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'POTENTIAL' THEN c.id END) AS potential_count,
        COUNT(DISTINCT CASE WHEN o.status = 'OPEN' AND o.deleted_at IS NULL THEN o.id END) AS open_opp_count,
        COALESCE(SUM(CASE WHEN o.status = 'OPEN' AND o.deleted_at IS NULL THEN o.amount_usd ELSE 0 END), 0) AS open_opp_usd
       FROM crm_companies c
       LEFT JOIN crm_opportunities o ON o.company_id = c.id
       WHERE ${compVis.sql} AND c.region IS NOT NULL AND c.region <> ''
       GROUP BY c.region
       ORDER BY company_count DESC`,
      compVis.params,
    );

    const byCity = await this.db.query<any[]>(
      `SELECT
        TRIM(c.city) AS city,
        MAX(c.district) AS district,
        MAX(c.province) AS province,
        COUNT(DISTINCT c.id) AS company_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'CURRENT' THEN c.id END) AS current_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'SAMPLE' THEN c.id END) AS sample_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'POTENTIAL' THEN c.id END) AS potential_count,
        COUNT(DISTINCT CASE WHEN o.status = 'OPEN' AND o.deleted_at IS NULL THEN o.id END) AS open_opp_count,
        COALESCE(SUM(CASE WHEN o.status = 'OPEN' AND o.deleted_at IS NULL THEN o.amount_usd ELSE 0 END), 0) AS open_opp_usd
       FROM crm_companies c
       LEFT JOIN crm_opportunities o ON o.company_id = c.id
       WHERE ${compVis.sql}
         AND c.city IS NOT NULL
         AND TRIM(c.city) <> ''
         AND LOWER(TRIM(c.city)) <> 'please select'
       GROUP BY TRIM(c.city)
       ORDER BY company_count DESC
       LIMIT 60`,
      compVis.params,
    );

    const byDistrict = await this.db.query<any[]>(
      `SELECT
        c.district,
        MAX(c.province) AS province,
        COUNT(DISTINCT c.id) AS company_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'CURRENT' THEN c.id END) AS current_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'SAMPLE' THEN c.id END) AS sample_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'POTENTIAL' THEN c.id END) AS potential_count,
        COUNT(DISTINCT CASE WHEN o.status = 'OPEN' AND o.deleted_at IS NULL THEN o.id END) AS open_opp_count,
        COALESCE(SUM(CASE WHEN o.status = 'OPEN' AND o.deleted_at IS NULL THEN o.amount_usd ELSE 0 END), 0) AS open_opp_usd
       FROM crm_companies c
       LEFT JOIN crm_opportunities o ON o.company_id = c.id
       WHERE ${compVis.sql} AND c.district IS NOT NULL AND c.district <> ''
       GROUP BY c.district
       ORDER BY company_count DESC`,
      compVis.params,
    );

    const byProvince = await this.db.query<any[]>(
      `SELECT
        c.province,
        COUNT(DISTINCT c.id) AS company_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'CURRENT' THEN c.id END) AS current_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'SAMPLE' THEN c.id END) AS sample_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'POTENTIAL' THEN c.id END) AS potential_count,
        COUNT(DISTINCT CASE WHEN o.status = 'OPEN' AND o.deleted_at IS NULL THEN o.id END) AS open_opp_count,
        COALESCE(SUM(CASE WHEN o.status = 'OPEN' AND o.deleted_at IS NULL THEN o.amount_usd ELSE 0 END), 0) AS open_opp_usd
       FROM crm_companies c
       LEFT JOIN crm_opportunities o ON o.company_id = c.id
       WHERE ${compVis.sql} AND c.province IS NOT NULL AND c.province <> ''
       GROUP BY c.province
       ORDER BY company_count DESC`,
      compVis.params,
    );

    const byCloseMonth = await this.db.query<any[]>(
      `SELECT
        COALESCE(DATE_FORMAT(o.expected_close_date, '%Y-%m'), 'NO_DATE') AS month_key,
        COUNT(*) AS deal_count,
        COALESCE(SUM(o.amount_usd), 0) AS total_usd,
        COALESCE(SUM(CASE WHEN o.win_probability >= 70 THEN o.amount_usd ELSE 0 END), 0) AS likely_usd,
        SUM(CASE WHEN o.win_probability >= 70 THEN 1 ELSE 0 END) AS likely_count,
        ROUND(COALESCE(AVG(o.win_probability), 0), 0) AS avg_win_pct,
        COALESCE(SUM(o.amount_usd * o.win_probability / 100), 0) AS weighted_usd
       FROM crm_opportunities o
       LEFT JOIN crm_companies c ON c.id = o.company_id
       WHERE ${oppVis.sql} AND o.status = 'OPEN'
       GROUP BY COALESCE(DATE_FORMAT(o.expected_close_date, '%Y-%m'), 'NO_DATE')
       ORDER BY (month_key = 'NO_DATE') ASC, month_key ASC`,
      oppVis.params,
    );

    const byStage = await this.db.query<any[]>(
      `SELECT
        s.id AS stage_id,
        s.stage_name,
        COUNT(o.id) AS deal_count,
        COALESCE(SUM(o.amount_usd), 0) AS total_usd
       FROM crm_pipeline_stages s
       LEFT JOIN crm_opportunities o ON o.stage_id = s.id AND o.deleted_at IS NULL AND o.status = 'OPEN'
       LEFT JOIN crm_companies c ON c.id = o.company_id
       WHERE s.is_won = 0 AND s.is_lost = 0
         AND (o.id IS NULL OR (${oppVis.sql}))
       GROUP BY s.id, s.stage_name, s.sort_order
       ORDER BY s.sort_order ASC`,
      oppVis.params,
    );

    let repWorkload: any[] = [];
    if (user.role === 'SUPER_ADMIN' || user.role === 'DIVISION_ADMIN' || user.role === 'MANAGER') {
      const repClauses = [`u.is_active = 1`];
      const repParams: any[] = [];
      if (user.role === 'SUPER_ADMIN') {
        if (division) {
          repClauses.push(`(u.erp_company_id = ? OR u.role = 'SUPER_ADMIN')`);
          repParams.push(division);
        }
      } else if (user.role === 'DIVISION_ADMIN') {
        repClauses.push(`u.erp_company_id = ?`);
        repParams.push(Number(user.erp_company_id ?? 3));
      } else if (user.role === 'MANAGER') {
        const tids = (user.teamIds || []).map(Number).filter((n) => Number.isFinite(n) && n > 0);
        if (tids.length > 0) {
          const ph = tids.map(() => '?').join(',');
          repClauses.push(`(u.id = ? OR EXISTS (SELECT 1 FROM crm_team_members tm WHERE tm.team_id IN (${ph}) AND tm.user_id = u.id))`);
          repParams.push(user.id, ...tids);
        } else {
          repClauses.push(`u.id = ?`);
          repParams.push(user.id);
        }
      }

      repWorkload = await this.db.query<any[]>(
        `SELECT
          u.id AS user_id,
          u.full_name,
          (SELECT COUNT(*) FROM crm_opportunities o
           LEFT JOIN crm_companies c ON c.id = o.company_id
           WHERE ${oppVis.sql} AND o.status = 'OPEN' AND o.owner_id = u.id) AS open_deals,
          (SELECT COALESCE(SUM(o.amount_usd), 0) FROM crm_opportunities o
           LEFT JOIN crm_companies c ON c.id = o.company_id
           WHERE ${oppVis.sql} AND o.status = 'OPEN' AND o.owner_id = u.id) AS open_usd,
          (SELECT COUNT(*) FROM crm_activities a
           LEFT JOIN crm_companies c ON c.id = a.company_id
           WHERE a.activity_type = 'TASK' AND a.completed_at IS NULL
             AND a.due_at IS NOT NULL AND a.due_at < NOW()
             AND a.assigned_to = u.id
             AND (a.company_id IS NULL OR (${compVis.sql}))) AS overdue_tasks,
          (SELECT COUNT(*) FROM (
             SELECT e1.company_id, MAX(e1.sent_at) AS max_sent_at
             FROM crm_emails e1
             WHERE e1.sent_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) AND ${emailPrivacySql(user, 'e1')}
             GROUP BY e1.company_id
           ) latest
           INNER JOIN crm_emails e ON e.company_id = latest.company_id AND e.sent_at = latest.max_sent_at AND ${emailPrivacySql(user, 'e')}
           INNER JOIN crm_companies c ON c.id = e.company_id
           WHERE ${compVis.sql}
             AND (c.sales_person_id = u.id OR c.account_holder_id = u.id)
             AND e.direction = 'INBOUND'
             AND e.sent_at < DATE_SUB(NOW(), INTERVAL 48 HOUR)) AS unanswered_emails
         FROM crm_users u
         WHERE ${repClauses.join(' AND ')}
         HAVING (open_deals > 0 OR overdue_tasks > 0 OR unanswered_emails > 0)
         ORDER BY (overdue_tasks + unanswered_emails) DESC, open_usd DESC
         LIMIT 12`,
        [...oppVis.params, ...oppVis.params, ...compVis.params, ...compVis.params, ...repParams],
      );
    }

    return {
      companyStats,
      oppStats,
      byCountry,
      byRegion,
      byProvince,
      byDistrict,
      byCity,
      byStage,
      byCloseMonth,
      repWorkload,
    };
  }

  async getCloseMonthDeals(user: CrmAuthUser, monthKey: string, division?: number | null) {
    const oppVis = buildOpportunityVisibilityWhere(user, 'o', 'c', division);
    const isNoDate = !monthKey || monthKey === 'NO_DATE';
    const monthFilter = isNoDate
      ? 'o.expected_close_date IS NULL'
      : `DATE_FORMAT(o.expected_close_date, '%Y-%m') = ?`;
    const params = isNoDate ? oppVis.params : [...oppVis.params, monthKey];

    return this.db.query<any[]>(
      `SELECT
        o.id,
        o.title,
        o.amount,
        o.currency,
        o.amount_usd,
        o.win_probability,
        o.expected_close_date,
        c.id AS company_id,
        c.name AS company_name,
        c.country,
        s.stage_name,
        u.full_name AS owner_name
       FROM crm_opportunities o
       LEFT JOIN crm_companies c ON c.id = o.company_id
       LEFT JOIN crm_pipeline_stages s ON s.id = o.stage_id
       LEFT JOIN crm_users u ON u.id = o.owner_id
       WHERE ${oppVis.sql} AND o.status = 'OPEN' AND ${monthFilter}
       ORDER BY o.win_probability DESC, o.amount_usd DESC, o.expected_close_date ASC`,
      params,
    );
  }

  private async ensureAiBriefTable() {
    if (this.aiBriefTableReady) return;
    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS crm_ai_dashboard_briefs (
        cache_key VARCHAR(120) NOT NULL PRIMARY KEY,
        user_id INT NOT NULL,
        role VARCHAR(32) NOT NULL,
        division_id INT NULL,
        brief_date DATE NOT NULL,
        mode VARCHAR(24) NOT NULL,
        brief_json LONGTEXT NOT NULL,
        metrics_json LONGTEXT NULL,
        model VARCHAR(64) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_user_date (user_id, brief_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    this.aiBriefTableReady = true;
  }

  private buildAiBriefCacheKey(user: CrmAuthUser, isAdmin: boolean, division?: number | null) {
    const todayIso = new Date().toISOString().slice(0, 10);
    return {
      todayIso,
      mode: isAdmin ? 'EXECUTIVE' : 'REP',
      cacheKey: `${user.id}:${isAdmin ? 'EXEC' : 'REP'}:${division || 'ALL'}:${todayIso}`,
    };
  }

  private safeJsonParse<T>(raw: any, fallback: T): T {
    if (raw == null) return fallback;
    if (typeof raw !== 'string') return raw as T;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  async getDashboardAiBrief(user: CrmAuthUser, division?: number | null) {
    await this.ensureAiBriefTable();
    const isAdmin = user.role === 'SUPER_ADMIN' || user.role === 'DIVISION_ADMIN';
    const { mode, cacheKey } = this.buildAiBriefCacheKey(user, isAdmin, division);

    const rows = await this.db.query<any[]>(
      `SELECT mode, brief_json, metrics_json, model, created_at
       FROM crm_ai_dashboard_briefs
       WHERE cache_key = ?
       LIMIT 1`,
      [cacheKey],
    );

    const liveMetrics = await this.collectDashboardBriefMetrics(user, isAdmin, division);

    const row = rows?.[0];
    if (!row) {
      return {
        cached: false,
        mode,
        generated_at: null,
        model: null,
        metrics: liveMetrics,
        brief: null,
      };
    }

    return {
      cached: true,
      mode: row.mode || mode,
      generated_at: row.created_at,
      model: row.model || null,
      metrics: liveMetrics,
      brief: this.safeJsonParse(row.brief_json, null),
    };
  }

  private async collectDashboardBriefMetrics(
    user: CrmAuthUser,
    isAdmin: boolean,
    division?: number | null,
  ) {
    const compVis = buildCompanyVisibilityWhere(user, 'c', division);
    const oppVis = buildOpportunityVisibilityWhere(user, 'o', 'c', division);

    let repCompSql = compVis.sql;
    let repCompParams = [...compVis.params];
    let repOppSql = oppVis.sql;
    let repOppParams = [...oppVis.params];

    if (!isAdmin) {
      const assignedCheck = await this.db.query<any[]>(
        `SELECT COUNT(*) AS cnt FROM crm_companies c
         WHERE ${compVis.sql} AND (c.sales_person_id = ? OR c.account_holder_id = ?)`,
        [...compVis.params, user.id, user.id],
      );
      if (Number(assignedCheck?.[0]?.cnt || 0) > 0) {
        repCompSql = `(${compVis.sql}) AND (c.sales_person_id = ? OR c.account_holder_id = ?)`;
        repCompParams = [...compVis.params, user.id, user.id];
        repOppSql = `(${oppVis.sql}) AND (o.owner_id = ? OR c.sales_person_id = ? OR c.account_holder_id = ?)`;
        repOppParams = [...oppVis.params, user.id, user.id, user.id];
      }
    }

    const unansweredHours = isAdmin ? 48 : 24;
    const silentDays = isAdmin ? 45 : 30;
    const taskOwnerClause = isAdmin
      ? ''
      : `AND (a.assigned_to = ${Number(user.id)} OR a.created_by = ${Number(user.id)})`;

    const [
      oppSnapRows,
      unansweredEmails,
      silentAccounts,
      silentCountRows,
      overdueTasks,
      priorityDeals,
    ] = await Promise.all([
      this.db.query<any[]>(
        `SELECT
          SUM(CASE WHEN o.status = 'OPEN' THEN 1 ELSE 0 END) AS open_opps,
          COALESCE(SUM(CASE WHEN o.status = 'OPEN' THEN o.amount_usd ELSE 0 END), 0) AS pipeline_usd,
          COALESCE(SUM(CASE WHEN o.status = 'OPEN' AND o.win_probability >= 70 THEN o.amount_usd ELSE 0 END), 0) AS likely_usd,
          SUM(CASE WHEN o.status = 'OPEN' AND o.win_probability >= 70 THEN 1 ELSE 0 END) AS likely_count,
          SUM(CASE WHEN o.status = 'WON' AND o.updated_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) THEN 1 ELSE 0 END) AS won_30d_count,
          COALESCE(SUM(CASE WHEN o.status = 'WON' AND o.updated_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) THEN o.amount_usd ELSE 0 END), 0) AS won_30d_usd,
          SUM(CASE WHEN o.status = 'LOST' AND o.updated_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) THEN 1 ELSE 0 END) AS lost_30d_count
         FROM crm_opportunities o
         LEFT JOIN crm_companies c ON c.id = o.company_id
         WHERE ${repOppSql}`,
        repOppParams,
      ),
      this.db.query<any[]>(
        `SELECT
          c.id AS company_id,
          c.name AS company_name,
          c.country,
          c.customer_type,
          e.subject,
          TIMESTAMPDIFF(HOUR, e.sent_at, NOW()) AS hours_waiting,
          sp.full_name AS sales_person_name
         FROM (
           SELECT e1.company_id, MAX(e1.sent_at) AS max_sent_at
           FROM crm_emails e1
           WHERE e1.sent_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) AND ${emailPrivacySql(user, 'e1')}
           GROUP BY e1.company_id
         ) latest
         INNER JOIN crm_emails e ON e.company_id = latest.company_id AND e.sent_at = latest.max_sent_at AND ${emailPrivacySql(user, 'e')}
         INNER JOIN crm_companies c ON c.id = e.company_id
         LEFT JOIN crm_users sp ON sp.id = c.sales_person_id
         WHERE ${repCompSql}
           AND e.direction = 'INBOUND'
           AND e.sent_at < DATE_SUB(NOW(), INTERVAL ${unansweredHours} HOUR)
         ORDER BY e.sent_at ASC
         LIMIT 8`,
        repCompParams,
      ),
      this.db.query<any[]>(
        `SELECT
          c.id AS company_id,
          c.name AS company_name,
          c.country,
          c.customer_type,
          DATEDIFF(NOW(), COALESCE(
            NULLIF(GREATEST(
              COALESCE((SELECT MAX(e.sent_at) FROM crm_emails e WHERE e.company_id = c.id AND ${emailPrivacySql(user, 'e')}), '1970-01-01 00:00:00'),
              COALESCE((SELECT MAX(a.created_at) FROM crm_activities a WHERE a.company_id = c.id), '1970-01-01 00:00:00')
            ), '1970-01-01 00:00:00'),
            c.created_at
          )) AS days_silent,
          sp.full_name AS sales_person_name
         FROM crm_companies c
         LEFT JOIN crm_users sp ON sp.id = c.sales_person_id
         WHERE ${repCompSql}
           AND c.customer_type IN ('CURRENT', 'SAMPLE')
         HAVING days_silent >= ${silentDays}
         ORDER BY (c.customer_type = 'CURRENT') DESC, days_silent DESC
         LIMIT 20`,
        repCompParams,
      ),
      this.db.query<any[]>(
        `SELECT COUNT(*) AS cnt FROM (
           SELECT
             DATEDIFF(NOW(), COALESCE(
               NULLIF(GREATEST(
                 COALESCE((SELECT MAX(e.sent_at) FROM crm_emails e WHERE e.company_id = c.id AND ${emailPrivacySql(user, 'e')}), '1970-01-01 00:00:00'),
                 COALESCE((SELECT MAX(a.created_at) FROM crm_activities a WHERE a.company_id = c.id), '1970-01-01 00:00:00')
               ), '1970-01-01 00:00:00'),
               c.created_at
             )) AS days_silent
           FROM crm_companies c
           WHERE ${repCompSql}
             AND c.customer_type IN ('CURRENT', 'SAMPLE')
           HAVING days_silent >= ${silentDays}
         ) s`,
        repCompParams,
      ),
      this.db.query<any[]>(
        `SELECT
          a.id,
          a.subject,
          a.due_at,
          (a.due_at IS NOT NULL AND a.due_at < NOW()) AS is_overdue,
          a.company_id,
          c.name AS company_name,
          o.title AS opportunity_title,
          u.full_name AS assigned_to_name
         FROM crm_activities a
         LEFT JOIN crm_companies c ON c.id = a.company_id
         LEFT JOIN crm_opportunities o ON o.id = a.opportunity_id
         LEFT JOIN crm_users u ON u.id = a.assigned_to
         WHERE a.activity_type = 'TASK'
           AND a.completed_at IS NULL
           AND (o.id IS NULL OR o.deleted_at IS NULL)
           AND (a.due_at IS NULL OR a.due_at <= DATE_ADD(NOW(), INTERVAL 3 DAY))
           ${taskOwnerClause}
         ORDER BY (a.due_at IS NULL) ASC, a.due_at ASC
         LIMIT 8`,
      ),
      this.db.query<any[]>(
        `SELECT
          o.id,
          o.title,
          o.company_id,
          c.name AS company_name,
          o.amount_usd,
          o.win_probability,
          DATE_FORMAT(o.expected_close_date, '%Y-%m-%d') AS expected_close_date,
          s.stage_name,
          u.full_name AS owner_name
         FROM crm_opportunities o
         LEFT JOIN crm_companies c ON c.id = o.company_id
         LEFT JOIN crm_pipeline_stages s ON s.id = o.stage_id
         LEFT JOIN crm_users u ON u.id = o.owner_id
         WHERE ${repOppSql} AND o.status = 'OPEN'
         ORDER BY (o.expected_close_date IS NULL) ASC, o.expected_close_date ASC, o.win_probability DESC, o.amount_usd DESC
         LIMIT 8`,
        repOppParams,
      ),
    ]);

    const oppSnap = oppSnapRows?.[0] || {};
    const overdueCount = (overdueTasks || []).filter((t) => Number(t.is_overdue) === 1).length;
    const closingSoonCount = (priorityDeals || []).filter((d) => {
      if (!d.expected_close_date) return false;
      const diffDays = (new Date(d.expected_close_date).getTime() - Date.now()) / 86400000;
      return diffDays <= 30;
    }).length;

    return {
      scope: isAdmin ? 'EXECUTIVE' : 'REP',
      unanswered_threshold_hours: unansweredHours,
      silent_threshold_days: silentDays,
      open_opps: Number(oppSnap.open_opps || 0),
      pipeline_usd: Number(oppSnap.pipeline_usd || 0),
      likely_usd: Number(oppSnap.likely_usd || 0),
      likely_count: Number(oppSnap.likely_count || 0),
      won_30d_count: Number(oppSnap.won_30d_count || 0),
      won_30d_usd: Number(oppSnap.won_30d_usd || 0),
      lost_30d_count: Number(oppSnap.lost_30d_count || 0),
      unanswered_count: (unansweredEmails || []).length,
      silent_accounts_count: Number(silentCountRows?.[0]?.cnt ?? (silentAccounts || []).length),
      overdue_tasks_count: overdueCount,
      due_soon_tasks_count: (overdueTasks || []).length,
      closing_soon_count: closingSoonCount,
      unanswered_emails: unansweredEmails || [],
      silent_accounts: silentAccounts || [],
      tasks: overdueTasks || [],
      priority_deals: priorityDeals || [],
    };
  }

  async generateDashboardAiBrief(
    user: CrmAuthUser,
    division?: number | null,
    refresh = false,
  ) {
    await this.ensureAiBriefTable();
    const isAdmin = user.role === 'SUPER_ADMIN' || user.role === 'DIVISION_ADMIN';

    if (!refresh) {
      const existing = await this.getDashboardAiBrief(user, division);
      if (existing.cached && existing.brief) {
        return existing;
      }
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      throw new BadRequestException('Gemini API key is not configured on the server.');
    }

    const metrics = await this.collectDashboardBriefMetrics(user, isAdmin, division);
    const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();

    const roleInstruction = isAdmin
      ? `You are an executive sales analyst for Earthfoam (a Sri Lankan natural latex mattress & foam manufacturer). Produce a crisp Executive Brief for management summarizing pipeline health, likely wins, unanswered customer inquiries (>${metrics.unanswered_threshold_hours}h), silent key accounts (${metrics.silent_threshold_days}+ days), and overdue follow-ups.`
      : `You are a daily sales coach for ${user.full_name || 'the sales rep'} at Earthfoam (a Sri Lankan natural latex manufacturer). Produce a crisp, motivating Daily Action Plan prioritized by urgency: unanswered customer emails, overdue/due-today tasks, closing-soon deals, and silent assigned accounts.`;

    const prompt = `${roleInstruction}

Strict rules:
- Use ONLY the company names, deal titles, IDs, and numbers present in the JSON below. Never invent data.
- Keep every bullet short, specific, and scannable for a busy reader.
- Return valid JSON matching this exact schema:
{
  "headline": "1 crisp sentence summarizing today's top takeaway",
  "highlights": ["3-4 short factual bullets with numbers and company names"],
  "priority_actions": [
    {
      "title": "Short action title (max 8 words)",
      "detail": "1 concise sentence explaining why and what to do",
      "urgency": "HIGH",
      "company_id": 123,
      "action_type": "EMAIL"
    }
  ],
  "risks_or_alerts": ["2-3 short risk bullets, or empty array if none"]
}

Rules for priority_actions:
- Return 3 to 5 items sorted highest urgency first.
- urgency must be one of: "HIGH", "MEDIUM", "LOW".
- action_type must be one of: "EMAIL", "COMPANY", "TASK", "OPPORTUNITY".
- Set company_id to the exact numeric company_id from the data when applicable, or null if not tied to a company.

CRM Data Snapshot:
${JSON.stringify(metrics)}`;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const quotaSlot = await reserveDailyTextAiQuota(
      this.db,
      user,
      'DASHBOARD_BRIEF',
      division ? `div-${division}` : null,
    );

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.25,
            responseMimeType: 'application/json',
          },
        }),
      });
    } catch (err) {
      await quotaSlot.release();
      throw err;
    }

    if (!res.ok) {
      await quotaSlot.release();
      const errText = await res.text().catch(() => '');
      throw new BadRequestException(
        `Gemini API request failed (${res.status}): ${errText.slice(0, 200)}`,
      );
    }

    let json: any;
    try {
      json = await res.json();
    } catch (err) {
      await quotaSlot.release();
      throw err;
    }
    const rawText: string =
      json?.candidates?.[0]?.content?.parts
        ?.map((p: any) => p?.text || '')
        .join('')
        .trim() || '';

    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();

    const parsed = this.safeJsonParse<any>(cleaned, null);
    if (!parsed || typeof parsed !== 'object') {
      await quotaSlot.release();
      throw new BadRequestException('AI returned an unexpected format. Please try refreshing.');
    }

    const brief = {
      headline: String(parsed.headline || 'Pipeline & account summary ready.').trim(),
      highlights: Array.isArray(parsed.highlights)
        ? parsed.highlights.map((x: any) => String(x)).filter(Boolean).slice(0, 5)
        : [],
      priority_actions: Array.isArray(parsed.priority_actions)
        ? parsed.priority_actions.slice(0, 5).map((a: any) => ({
            title: String(a?.title || 'Follow up').trim(),
            detail: String(a?.detail || '').trim(),
            urgency: ['HIGH', 'MEDIUM', 'LOW'].includes(String(a?.urgency || '').toUpperCase())
              ? String(a.urgency).toUpperCase()
              : 'MEDIUM',
            company_id: a?.company_id ? Number(a.company_id) : null,
            action_type: ['EMAIL', 'COMPANY', 'TASK', 'OPPORTUNITY'].includes(
              String(a?.action_type || '').toUpperCase(),
            )
              ? String(a.action_type).toUpperCase()
              : 'COMPANY',
          }))
        : [],
      risks_or_alerts: Array.isArray(parsed.risks_or_alerts)
        ? parsed.risks_or_alerts.map((x: any) => String(x)).filter(Boolean).slice(0, 4)
        : [],
    };

    const { todayIso, mode, cacheKey } = this.buildAiBriefCacheKey(user, isAdmin, division);

    await this.db.execute(
      `INSERT INTO crm_ai_dashboard_briefs
        (cache_key, user_id, role, division_id, brief_date, mode, brief_json, metrics_json, model)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        role = VALUES(role),
        division_id = VALUES(division_id),
        mode = VALUES(mode),
        brief_json = VALUES(brief_json),
        metrics_json = VALUES(metrics_json),
        model = VALUES(model),
        created_at = CURRENT_TIMESTAMP`,
      [
        cacheKey,
        user.id,
        user.role,
        division || null,
        todayIso,
        mode,
        JSON.stringify(brief),
        JSON.stringify(metrics),
        model,
      ],
    );

    return {
      cached: false,
      mode,
      generated_at: new Date().toISOString(),
      model,
      metrics,
      brief,
    };
  }

  private async callGeminiJson<T>(prompt: string, temperature = 0.2): Promise<T> {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      throw new BadRequestException('Gemini API key is not configured on the server.');
    }
    const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new BadRequestException(
        `Gemini API request failed (${res.status}): ${errText.slice(0, 200)}`,
      );
    }

    const json = (await res.json()) as any;
    const rawText: string =
      json?.candidates?.[0]?.content?.parts
        ?.map((p: any) => p?.text || '')
        .join('')
        .trim() || '';

    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();

    const parsed = this.safeJsonParse<T | null>(cleaned, null);
    if (!parsed || typeof parsed !== 'object') {
      throw new BadRequestException('AI returned an unexpected format. Please try again.');
    }
    return parsed;
  }

  private async runCopilotTool(
    user: CrmAuthUser,
    tool: string,
    filters: Record<string, any>,
    division?: number | null,
  ) {
    const compVis = buildCompanyVisibilityWhere(user, 'c', division);
    const oppVis = buildOpportunityVisibilityWhere(user, 'o', 'c', division);
    const limit = Math.min(Math.max(Number(filters?.limit) || 12, 1), 20);
    const isAdmin = user.role === 'SUPER_ADMIN' || user.role === 'DIVISION_ADMIN';

    switch (tool) {
      case 'companies': {
        const clauses = [compVis.sql];
        const params: any[] = [...compVis.params];

        if (filters?.search) {
          const q = `%${String(filters.search).trim()}%`;
          clauses.push(`(c.name LIKE ? OR c.country LIKE ? OR c.region LIKE ?)`);
          params.push(q, q, q);
        }
        if (filters?.country) {
          clauses.push(`c.country LIKE ?`);
          params.push(`%${String(filters.country).trim()}%`);
        }
        if (filters?.region) {
          clauses.push(`c.region LIKE ?`);
          params.push(`%${String(filters.region).trim()}%`);
        }
        if (['CURRENT', 'SAMPLE', 'POTENTIAL'].includes(String(filters?.customer_type || '').toUpperCase())) {
          clauses.push(`c.customer_type = ?`);
          params.push(String(filters.customer_type).toUpperCase());
        }
        if (filters?.assigned_to_me) {
          clauses.push(`(c.sales_person_id = ? OR c.account_holder_id = ?)`);
          params.push(user.id, user.id);
        }

        const rows = await this.db.query<any[]>(
          `SELECT
            c.id,
            c.name,
            c.country,
            c.region,
            c.customer_type,
            sp.full_name AS sales_person_name,
            (SELECT COUNT(*) FROM crm_opportunities op WHERE op.company_id = c.id AND op.deleted_at IS NULL AND op.status = 'OPEN') AS open_opp_count,
            (SELECT COALESCE(SUM(op.amount_usd), 0) FROM crm_opportunities op WHERE op.company_id = c.id AND op.deleted_at IS NULL AND op.status = 'OPEN') AS open_opp_usd,
            NULLIF(GREATEST(
              COALESCE((SELECT MAX(e.sent_at) FROM crm_emails e WHERE e.company_id = c.id AND ${emailPrivacySql(user, 'e')}), '1970-01-01 00:00:00'),
              COALESCE((SELECT MAX(a.created_at) FROM crm_activities a WHERE a.company_id = c.id), '1970-01-01 00:00:00')
            ), '1970-01-01 00:00:00') AS last_interacted_at
           FROM crm_companies c
           LEFT JOIN crm_users sp ON sp.id = c.sales_person_id
           WHERE ${clauses.join(' AND ')}
           ORDER BY open_opp_usd DESC, c.updated_at DESC
           LIMIT ${limit}`,
          params,
        );
        return { tool, count: rows.length, rows };
      }

      case 'opportunities': {
        const clauses = [oppVis.sql];
        const params: any[] = [...oppVis.params];
        const status = ['OPEN', 'WON', 'LOST'].includes(String(filters?.status || '').toUpperCase())
          ? String(filters.status).toUpperCase()
          : 'OPEN';
        clauses.push(`o.status = ?`);
        params.push(status);

        if (filters?.search) {
          const q = `%${String(filters.search).trim()}%`;
          clauses.push(`(o.title LIKE ? OR c.name LIKE ?)`);
          params.push(q, q);
        }
        if (filters?.country) {
          clauses.push(`c.country LIKE ?`);
          params.push(`%${String(filters.country).trim()}%`);
        }
        if (filters?.region) {
          clauses.push(`c.region LIKE ?`);
          params.push(`%${String(filters.region).trim()}%`);
        }
        if (filters?.min_amount_usd != null && Number.isFinite(Number(filters.min_amount_usd))) {
          clauses.push(`o.amount_usd >= ?`);
          params.push(Number(filters.min_amount_usd));
        }
        if (filters?.min_win_prob != null && Number.isFinite(Number(filters.min_win_prob))) {
          clauses.push(`o.win_probability >= ?`);
          params.push(Number(filters.min_win_prob));
        }
        if (filters?.close_month && /^\d{4}-\d{2}$/.test(String(filters.close_month).trim())) {
          clauses.push(`DATE_FORMAT(o.expected_close_date, '%Y-%m') = ?`);
          params.push(String(filters.close_month).trim());
        }
        if (filters?.assigned_to_me) {
          clauses.push(`(o.owner_id = ? OR c.sales_person_id = ? OR c.account_holder_id = ?)`);
          params.push(user.id, user.id, user.id);
        }

        const rows = await this.db.query<any[]>(
          `SELECT
            o.id,
            o.title,
            o.company_id,
            c.name AS company_name,
            c.country,
            o.status,
            o.amount_usd,
            o.win_probability,
            DATE_FORMAT(o.expected_close_date, '%Y-%m-%d') AS expected_close_date,
            s.stage_name,
            u.full_name AS owner_name
           FROM crm_opportunities o
           LEFT JOIN crm_companies c ON c.id = o.company_id
           LEFT JOIN crm_pipeline_stages s ON s.id = o.stage_id
           LEFT JOIN crm_users u ON u.id = o.owner_id
           WHERE ${clauses.join(' AND ')}
           ORDER BY o.win_probability DESC, o.amount_usd DESC, o.expected_close_date ASC
           LIMIT ${limit}`,
          params,
        );
        return { tool, count: rows.length, rows };
      }

      case 'unanswered_emails': {
        const hours = Math.min(Math.max(Number(filters?.hours_waiting) || 24, 1), 720);
        const clauses = [compVis.sql, `e.direction = 'INBOUND'`, `e.sent_at < DATE_SUB(NOW(), INTERVAL ? HOUR)`];
        const params: any[] = [...compVis.params, hours];

        if (filters?.country) {
          clauses.push(`c.country LIKE ?`);
          params.push(`%${String(filters.country).trim()}%`);
        }
        if (filters?.region) {
          clauses.push(`c.region LIKE ?`);
          params.push(`%${String(filters.region).trim()}%`);
        }
        if (filters?.assigned_to_me || !isAdmin) {
          if (filters?.assigned_to_me) {
            clauses.push(`(c.sales_person_id = ? OR c.account_holder_id = ?)`);
            params.push(user.id, user.id);
          }
        }

        const rows = await this.db.query<any[]>(
          `SELECT
            c.id AS company_id,
            c.name AS company_name,
            c.country,
            c.customer_type,
            e.id AS email_id,
            e.subject,
            TIMESTAMPDIFF(HOUR, e.sent_at, NOW()) AS hours_waiting,
            sp.full_name AS sales_person_name
           FROM (
             SELECT e1.company_id, MAX(e1.sent_at) AS max_sent_at
             FROM crm_emails e1
             WHERE e1.sent_at >= DATE_SUB(NOW(), INTERVAL 45 DAY) AND ${emailPrivacySql(user, 'e1')}
             GROUP BY e1.company_id
           ) latest
           INNER JOIN crm_emails e ON e.company_id = latest.company_id AND e.sent_at = latest.max_sent_at AND ${emailPrivacySql(user, 'e')}
           INNER JOIN crm_companies c ON c.id = e.company_id
           LEFT JOIN crm_users sp ON sp.id = c.sales_person_id
           WHERE ${clauses.join(' AND ')}
           ORDER BY e.sent_at ASC
           LIMIT ${limit}`,
          params,
        );
        return { tool, count: rows.length, rows };
      }

      case 'silent_accounts': {
        const days = Math.min(Math.max(Number(filters?.days_silent) || 30, 7), 365);
        const clauses = [compVis.sql];
        const params: any[] = [...compVis.params];

        if (['CURRENT', 'SAMPLE', 'POTENTIAL'].includes(String(filters?.customer_type || '').toUpperCase())) {
          clauses.push(`c.customer_type = ?`);
          params.push(String(filters.customer_type).toUpperCase());
        } else {
          clauses.push(`c.customer_type IN ('CURRENT', 'SAMPLE')`);
        }
        if (filters?.country) {
          clauses.push(`c.country LIKE ?`);
          params.push(`%${String(filters.country).trim()}%`);
        }
        if (filters?.region) {
          clauses.push(`c.region LIKE ?`);
          params.push(`%${String(filters.region).trim()}%`);
        }
        if (filters?.assigned_to_me) {
          clauses.push(`(c.sales_person_id = ? OR c.account_holder_id = ?)`);
          params.push(user.id, user.id);
        }

        const rows = await this.db.query<any[]>(
          `SELECT
            c.id AS company_id,
            c.name AS company_name,
            c.country,
            c.region,
            c.customer_type,
            DATEDIFF(NOW(), COALESCE(
              NULLIF(GREATEST(
                COALESCE((SELECT MAX(e.sent_at) FROM crm_emails e WHERE e.company_id = c.id AND ${emailPrivacySql(user, 'e')}), '1970-01-01 00:00:00'),
                COALESCE((SELECT MAX(a.created_at) FROM crm_activities a WHERE a.company_id = c.id), '1970-01-01 00:00:00')
              ), '1970-01-01 00:00:00'),
              c.created_at
            )) AS days_silent,
            sp.full_name AS sales_person_name
           FROM crm_companies c
           LEFT JOIN crm_users sp ON sp.id = c.sales_person_id
           WHERE ${clauses.join(' AND ')}
           HAVING days_silent >= ${days}
           ORDER BY days_silent DESC
           LIMIT ${limit}`,
          params,
        );
        return { tool, count: rows.length, rows };
      }

      case 'tasks': {
        const clauses = [
          `a.activity_type = 'TASK'`,
          `a.completed_at IS NULL`,
          `(o.id IS NULL OR o.deleted_at IS NULL)`,
        ];
        const params: any[] = [];

        if (filters?.assigned_to_me) {
          clauses.push(`(a.assigned_to = ? OR a.created_by = ?)`);
          params.push(user.id, user.id);
        } else if (user.role === 'SUPER_ADMIN') {
          if (division) {
            clauses.push(`(c.erp_company_id = ? OR (c.id IS NULL AND u.erp_company_id = ?))`);
            params.push(division, division);
          }
        } else if (user.role === 'DIVISION_ADMIN') {
          const divId = Number(user.erp_company_id ?? 3);
          clauses.push(`(c.erp_company_id = ? OR (c.id IS NULL AND u.erp_company_id = ?))`);
          params.push(divId, divId);
        } else if (
          user.role === 'MANAGER' &&
          Array.isArray(user.teamIds) &&
          user.teamIds.length > 0
        ) {
          const teamIds = user.teamIds.map(Number).filter((n) => Number.isFinite(n) && n > 0);
          if (teamIds.length > 0) {
            const placeholders = teamIds.map(() => '?').join(',');
            clauses.push(`(a.assigned_to = ? OR a.created_by = ? OR EXISTS (
              SELECT 1 FROM crm_team_members tm
              WHERE tm.team_id IN (${placeholders})
                AND tm.user_id IN (a.assigned_to, a.created_by)
            ))`);
            params.push(user.id, user.id, ...teamIds);
          } else {
            clauses.push(`(a.assigned_to = ? OR a.created_by = ?)`);
            params.push(user.id, user.id);
          }
        } else {
          clauses.push(`(a.assigned_to = ? OR a.created_by = ?)`);
          params.push(user.id, user.id);
        }
        if (filters?.overdue_only) {
          clauses.push(`a.due_at IS NOT NULL AND a.due_at < NOW()`);
        }

        const rows = await this.db.query<any[]>(
          `SELECT
            a.id,
            a.subject,
            DATE_FORMAT(a.due_at, '%Y-%m-%d %H:%i') AS due_at,
            (a.due_at IS NOT NULL AND a.due_at < NOW()) AS is_overdue,
            a.company_id,
            c.name AS company_name,
            o.title AS opportunity_title,
            u.full_name AS assigned_to_name
           FROM crm_activities a
           LEFT JOIN crm_companies c ON c.id = a.company_id
           LEFT JOIN crm_opportunities o ON o.id = a.opportunity_id
           LEFT JOIN crm_users u ON u.id = a.assigned_to
           WHERE ${clauses.join(' AND ')}
           ORDER BY (a.due_at IS NULL) ASC, a.due_at ASC
           LIMIT ${limit}`,
          params,
        );
        return { tool, count: rows.length, rows };
      }

      case 'email_search': {
        const keyword = String(filters?.keyword || '').trim();
        const clauses = [compVis.sql];
        const params: any[] = [...compVis.params];

        if (keyword) {
          const q = `%${keyword}%`;
          clauses.push(`(e.subject LIKE ? OR e.snippet LIKE ?)`);
          params.push(q, q);
        }
        if (filters?.company_name) {
          clauses.push(`c.name LIKE ?`);
          params.push(`%${String(filters.company_name).trim()}%`);
        }

        const rows = await this.db.query<any[]>(
          `SELECT
            e.id,
            e.company_id,
            c.name AS company_name,
            e.subject,
            e.snippet,
            e.direction,
            DATE_FORMAT(e.sent_at, '%Y-%m-%d %H:%i') AS sent_at
           FROM crm_emails e
           INNER JOIN crm_companies c ON c.id = e.company_id
           WHERE ${clauses.join(' AND ')} AND ${emailPrivacySql(user, 'e')}
           ORDER BY e.sent_at DESC
           LIMIT ${limit}`,
          params,
        );
        return { tool, count: rows.length, rows };
      }

      case 'app_help': {
        return {
          tool: 'app_help',
          user_role: user.role,
          guide: CRM_HELP_GUIDE,
        };
      }

      case 'upcoming_events': {
        const days = Math.min(Math.max(Number(filters?.days) || 60, 7), 365);
        const query: Record<string, string> = { days: String(days) };
        if (division) query.division = String(division);
        if (filters?.country) query.country = String(filters.country).trim();
        if (
          ['INTERNATIONAL', 'GREETING', 'TRADE_SHOW', 'OFFICE_CLOSED'].includes(
            String(filters?.category || '').toUpperCase(),
          )
        ) {
          query.category = String(filters.category).toUpperCase();
        }
        const res = await this.eventsService.listEvents(user, query);
        const allEvents = Array.isArray(res?.events) ? res.events : [];
        return {
          tool,
          total: allEvents.length,
          rows: allEvents.slice(0, limit).map((e: any) => ({
            id: e.id,
            title: e.title,
            event_date: e.event_date,
            days_until: e.days_until,
            category: e.category,
            country: e.country,
            countries: e.countries,
            account_count: e.account_count,
            suggested_subject: e.suggested_subject,
          })),
        };
      }

      case 'pipeline_summary':
      default: {
        const summary = await this.getDashboardSummary(user, division);
        return {
          tool: 'pipeline_summary',
          companyStats: summary.companyStats,
          oppStats: summary.oppStats,
          byRegion: (summary.byRegion || []).slice(0, 6),
          byCloseMonth: (summary.byCloseMonth || []).slice(0, 6),
        };
      }
    }
  }

  async askCopilot(
    user: CrmAuthUser,
    body: {
      question: string;
      division?: number | null;
      history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    },
  ) {
    const question = String(body?.question || '').trim();
    if (!question) {
      throw new BadRequestException('Please enter a question.');
    }

    const division = body?.division ? Number(body.division) : null;
    const recentHistory = Array.isArray(body?.history)
      ? body.history
          .slice(-4)
          .map((h) => `${h.role === 'assistant' ? 'Assistant' : 'User'}: ${String(h.text || '').slice(0, 300)}`)
          .join('\n')
      : '';

    const todayIso = new Date().toISOString().slice(0, 10);
    const plannerPrompt = `You are a CRM query planner for Earthfoam CRM. Today is ${todayIso}. User role: ${user.role}.
Given the user's question and recent chat context, pick 1 to 3 safe CRM lookup tools to fetch the exact data needed.

Available tools and their optional filters:
1. "companies": { "search": string, "country": string, "region": string, "customer_type": "CURRENT"|"SAMPLE"|"POTENTIAL", "assigned_to_me": boolean, "limit": number }
2. "opportunities": { "status": "OPEN"|"WON"|"LOST", "search": string, "country": string, "region": string, "min_amount_usd": number, "min_win_prob": number, "close_month": "YYYY-MM", "assigned_to_me": boolean, "limit": number }
3. "unanswered_emails": { "hours_waiting": number, "country": string, "region": string, "assigned_to_me": boolean, "limit": number }
4. "silent_accounts": { "days_silent": number, "customer_type": "CURRENT"|"SAMPLE"|"POTENTIAL", "country": string, "region": string, "assigned_to_me": boolean, "limit": number }
5. "tasks": { "overdue_only": boolean, "assigned_to_me": boolean, "limit": number }
6. "email_search": { "keyword": string, "company_name": string, "limit": number }
7. "pipeline_summary": {}
8. "upcoming_events": { "days": number, "country": string, "category": "INTERNATIONAL"|"GREETING"|"TRADE_SHOW"|"OFFICE_CLOSED", "limit": number } (use category="INTERNATIONAL" when asked about global/international events; omit category for all upcoming country & global holidays/events)
9. "app_help": {} (use when the user asks HOW to do something in Earthfoam CRM, WHERE a feature/button is located, or asks for a walkthrough of any CRM process such as linking Gmail/IMAP, generating a greeting image/text, copying BCC lists, summarizing emails, adding companies/deals, managing users/access, etc.)

Honesty rule:
- If the user asks about data that is NOT covered by these 9 CRM tools (for example: ERP production, inventory, shipments, invoices, HR, payroll, weather, or anything outside these CRM tools), return:
  { "unsupported": true, "unsupported_topic": "short description of what they asked", "queries": [] }
- Never pick "pipeline_summary" for unrelated questions.

Return JSON ONLY:
{
  "unsupported": false,
  "unsupported_topic": null,
  "queries": [
    { "tool": "tool_name", "filters": {} }
  ]
}

${recentHistory ? `Recent conversation:\n${recentHistory}\n` : ''}User question: ${question}`;

    const quotaSlot = await reserveDailyTextAiQuota(this.db, user, 'COPILOT', question.slice(0, 120));

    let plan: {
      unsupported?: boolean;
      unsupported_topic?: string | null;
      queries?: Array<{ tool: string; filters?: Record<string, any> }>;
    };
    try {
      plan = await this.callGeminiJson<{
        unsupported?: boolean;
        unsupported_topic?: string | null;
        queries?: Array<{ tool: string; filters?: Record<string, any> }>;
      }>(plannerPrompt, 0.1);
    } catch (err) {
      await quotaSlot.release();
      throw err;
    }

    const allowedTools = new Set([
      'companies',
      'opportunities',
      'unanswered_emails',
      'silent_accounts',
      'tasks',
      'email_search',
      'pipeline_summary',
      'upcoming_events',
      'app_help',
    ]);

    const plannedQueries = (Array.isArray(plan?.queries) ? plan.queries : [])
      .filter((q) => q && allowedTools.has(String(q.tool)))
      .slice(0, 3);

    if (plan?.unsupported === true || plannedQueries.length === 0) {
      const topic = String(plan?.unsupported_topic || '').trim();
      return {
        answer: topic
          ? `I don't have access to information about ${topic} yet — that data is not fed into CRM AI.`
          : `I don't have access to that information yet — that data is not fed into CRM AI.`,
        headline: `I don't have access to that information yet.`,
        kpis: [],
        chart: null,
        bullets: [],
        callout: {
          title: 'Not Connected to CRM AI Yet',
          text: topic
            ? `Data for "${topic}" is not fed into CRM AI yet. I can currently answer questions about companies, pipeline deals, customer emails, follow-up tasks, and upcoming events & holidays.`
            : `That information is not fed into CRM AI yet. I can currently answer questions about companies, pipeline deals, customer emails, follow-up tasks, and upcoming events & holidays.`,
          tone: 'info',
        },
        records: [],
        follow_ups: [
          'What are upcoming global events & holidays?',
          'Which customers have unanswered emails?',
          'Summarize pipeline health by region',
        ],
        tools_used: [],
      };
    }

    const effectiveQueries = plannedQueries;

    const toolResults = await Promise.all(
      effectiveQueries.map((q) =>
        this.runCopilotTool(user, String(q.tool), q.filters || {}, division),
      ),
    );

    const synthPrompt = `You are Earthfoam CRM Copilot, an executive sales & BI assistant for ${user.full_name || 'the user'} (${user.role}).
Present the answer as a crisp, visual executive card using ONLY the retrieved CRM data below. Never write long paragraphs or invent numbers/companies.

Return JSON ONLY matching this exact schema:
{
  "headline": "1 crisp executive takeaway sentence (max 18 words, no fluff)",
  "kpis": [
    { "label": "Pipeline", "value": "$500K", "sub": "25 open deals", "tone": "brand" }
  ],
  "chart": {
    "title": "Optional breakdown title (e.g. Pipeline & Accounts by Region)",
    "items": [
      { "label": "Northern America", "value": 500000, "display_value": "$500K", "sub": "115 companies · 25 deals", "region": "Northern America", "country": null }
    ]
  },
  "bullets": ["2-3 tight scannable bullets (max 16 words each)"],
  "callout": {
    "title": "Key Insight",
    "text": "1 short sentence highlighting the biggest gap, risk, or opportunity",
    "tone": "warning"
  },
  "records": [
    {
      "type": "COMPANY",
      "id": 123,
      "company_id": 123,
      "title": "Exact company or deal name",
      "subtitle": "Short context (e.g. USA · $45,000 · 75% win)",
      "badge": "Optional short status tag"
    }
  ],
  "follow_ups": ["2-3 short suggested follow-up questions"]
}

Rules:
- Never write long prose paragraphs. Keep "headline" to 1 sentence and "bullets" to 2-3 tight facts (or [] if "chart" + "records" already cover it).
- Include 2-4 "kpis" whenever numeric totals/counts exist. "tone" must be one of: "brand", "success", "warning", "danger", "neutral".
- Include "chart" whenever comparing regions, countries, close months, or stages (up to 6 items). "value" must be numeric for bar sizing; "display_value" is formatted cleanly (e.g. "$500K" or "334"). Set "chart": null when not comparing categories.
- Include "callout" ("tone": "info" | "warning" | "success") only when there is a notable gap, risk, or win; otherwise null.
- Include up to 8 most relevant "records" with exact numeric "id" and "company_id" from the retrieved data ("type": "COMPANY" | "OPPORTUNITY" | "EMAIL" | "TASK" | "EVENT" | "PAGE").
- If "app_help" tool was used:
  - Set "kpis": [] and "chart": null.
  - Put clear, numbered step-by-step walkthrough instructions in "bullets" (e.g. "1. Open Settings from the left sidebar...").
  - Include 1-2 "PAGE" records with "type": "PAGE", "title": "Go to <Screen Name>", "subtitle": "Short hint of what to click there", "badge": "Go here", and "route": exact route from the guide (e.g. "/settings", "/campaigns", "/emails", "/events", "/prospecting", "/companies", "/people", "/opportunities", "/tasks", "/").
- If a valid CRM tool returned 0 rows, state plainly that no matching items were found in that date range/filter without inventing numbers or claiming the CRM lacks the feature.

${recentHistory ? `Recent conversation:\n${recentHistory}\n` : ''}User question: ${question}

Retrieved CRM data:
${JSON.stringify(toolResults)}`;

    let synthesized: any;
    try {
      synthesized = await this.callGeminiJson<any>(synthPrompt, 0.2);
    } catch (err) {
      await quotaSlot.release();
      throw err;
    }

    const headline = String(
      synthesized?.headline || synthesized?.answer || 'Here is what I found in your CRM.',
    ).trim();

    const allowedTones = new Set(['brand', 'success', 'warning', 'danger', 'neutral']);
    const kpis = Array.isArray(synthesized?.kpis)
      ? synthesized.kpis
          .slice(0, 4)
          .map((k: any) => ({
            label: String(k?.label || '').trim(),
            value: String(k?.value ?? '').trim(),
            sub: k?.sub ? String(k.sub).trim() : null,
            tone: allowedTones.has(String(k?.tone || '').toLowerCase())
              ? String(k.tone).toLowerCase()
              : 'neutral',
          }))
          .filter((k: any) => k.label && k.value)
      : [];

    const rawChart = synthesized?.chart;
    const chart =
      rawChart && Array.isArray(rawChart.items) && rawChart.items.length > 0
        ? {
            title: String(rawChart.title || 'Breakdown').trim(),
            items: rawChart.items.slice(0, 6).map((item: any) => {
              const region = item?.region ? String(item.region).trim() : null;
              const country = item?.country ? String(item.country).trim() : null;
              const route = country
                ? `/companies?country=${encodeURIComponent(country)}`
                : region
                  ? `/companies?region=${encodeURIComponent(region)}`
                  : null;
              return {
                label: String(item?.label || '').trim(),
                value: Number(item?.value) || 0,
                display_value: String(item?.display_value ?? item?.value ?? '').trim(),
                sub: item?.sub ? String(item.sub).trim() : null,
                route,
              };
            }),
          }
        : null;

    const bullets = Array.isArray(synthesized?.bullets)
      ? synthesized.bullets.map((x: any) => String(x)).filter(Boolean).slice(0, 4)
      : [];

    const rawCallout = synthesized?.callout;
    const callout =
      rawCallout && rawCallout.text
        ? {
            title: String(rawCallout.title || 'Key Insight').trim(),
            text: String(rawCallout.text).trim(),
            tone: ['info', 'warning', 'success'].includes(String(rawCallout.tone || '').toLowerCase())
              ? String(rawCallout.tone).toLowerCase()
              : 'info',
          }
        : null;

    const rawRecords = Array.isArray(synthesized?.records) ? synthesized.records.slice(0, 8) : [];
    const records = rawRecords.map((r: any) => {
      const type = ['COMPANY', 'OPPORTUNITY', 'EMAIL', 'TASK', 'EVENT', 'PAGE'].includes(
        String(r?.type || '').toUpperCase(),
      )
        ? String(r.type).toUpperCase()
        : 'COMPANY';
      const id = r?.id ? Number(r.id) : null;
      const companyId = r?.company_id ? Number(r.company_id) : type === 'COMPANY' ? id : null;

      let route = '/companies';
      if (type === 'PAGE') {
        const candidate = String(r?.route || '').trim();
        route = ALLOWED_HELP_ROUTES.has(candidate) ? candidate : '/';
      } else if (type === 'EMAIL') {
        route = companyId ? `/emails?companyId=${companyId}` : '/emails';
      } else if (type === 'TASK') {
        route = '/tasks';
      } else if (type === 'OPPORTUNITY') {
        route = '/opportunities';
      } else if (type === 'EVENT') {
        route = '/events';
      } else {
        route = companyId ? `/companies?open=${companyId}` : '/companies';
      }

      return {
        type,
        id,
        company_id: companyId,
        title: String(r?.title || 'Record').trim(),
        subtitle: String(r?.subtitle || '').trim(),
        badge: r?.badge ? String(r.badge).trim() : null,
        route,
      };
    });

    const answer = [headline, ...bullets.map((b: string) => `- ${b}`)].filter(Boolean).join('\n');

    return {
      answer,
      headline,
      kpis,
      chart,
      bullets,
      callout,
      records,
      follow_ups: Array.isArray(synthesized?.follow_ups)
        ? synthesized.follow_ups.map((x: any) => String(x)).filter(Boolean).slice(0, 3)
        : [],
      tools_used: effectiveQueries.map((q) => q.tool),
    };
  }

  async unlockUser(caller: CrmAuthUser, userId: number) {
    const rows = await this.db.query<any[]>(
      `SELECT id, email, erp_company_id FROM crm_users WHERE id = ? LIMIT 1`,
      [userId],
    );
    const target = rows?.[0];
    if (!target) throw new BadRequestException('User not found.');
    if (
      caller.role !== 'SUPER_ADMIN' &&
      Number(target.erp_company_id) !== Number(caller.erp_company_id ?? 3)
    ) {
      throw new ForbiddenException('Cannot unlock users in another division.');
    }
    await this.db.execute(
      `UPDATE crm_users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?`,
      [userId],
    );
    await logSecurityEvent(this.db, {
      eventType: 'USER_UNLOCKED',
      severity: 'INFO',
      actorUserId: caller.id,
      actorEmail: caller.email,
      targetType: 'USER',
      targetId: userId,
      targetLabel: target.email,
    });
    return { ok: true, id: userId };
  }

  async getSecurityPolicyForAdmin() {
    return getSecurityPolicy(this.db);
  }

  async updateSecurityPolicyForAdmin(caller: CrmAuthUser, body: any) {
    const updated = await updateSecurityPolicy(this.db, body || {}, caller.id);
    await logSecurityEvent(this.db, {
      eventType: 'SECURITY_POLICY_UPDATED',
      severity: 'CRITICAL',
      actorUserId: caller.id,
      actorEmail: caller.email,
      targetType: 'SECURITY_POLICY',
      targetId: 1,
      targetLabel: 'Global Security Policy',
      details: updated,
    });
    return updated;
  }

  private buildSecurityAuditFilter(caller: CrmAuthUser, query: Record<string, string>) {
    const clauses: string[] = ['1=1'];
    const params: any[] = [];

    if (caller.role !== 'SUPER_ADMIN') {
      const callerDiv = Number(caller.erp_company_id ?? 3);
      clauses.push(
        `(a.actor_user_id IS NULL OR EXISTS (SELECT 1 FROM crm_users u WHERE u.id = a.actor_user_id AND u.erp_company_id = ?))`,
      );
      params.push(callerDiv);
    }

    const cat = String(query.category || '').toUpperCase();
    if (cat === 'AUTH') {
      clauses.push(`a.event_type LIKE 'AUTH_%'`);
    } else if (cat === 'ACCESS') {
      clauses.push(`(a.event_type LIKE 'USER_%' OR a.event_type LIKE 'TEAM_%' OR a.event_type = 'SECURITY_POLICY_UPDATED')`);
    } else if (cat === 'DATA') {
      clauses.push(`(a.event_type LIKE 'COMPANY_%' OR a.event_type LIKE 'CONTACT_%' OR a.event_type = 'EMAIL_PRIVACY_CHANGED')`);
    } else if (cat === 'AI') {
      clauses.push(`a.event_type LIKE 'AI_%'`);
    }

    if (query.severity && ['INFO', 'WARNING', 'CRITICAL'].includes(query.severity.toUpperCase())) {
      clauses.push(`a.severity = ?`);
      params.push(query.severity.toUpperCase());
    }

    if (query.search && query.search.trim()) {
      const q = `%${query.search.trim()}%`;
      clauses.push(
        `(a.event_type LIKE ? OR a.actor_email LIKE ? OR a.target_label LIKE ? OR a.ip_address LIKE ? OR a.details_json LIKE ?)`,
      );
      params.push(q, q, q, q, q);
    }

    return { whereSql: clauses.join(' AND '), params };
  }

  async getSecurityAuditLogs(caller: CrmAuthUser, query: Record<string, string>) {
    await ensureSecurityTables(this.db);
    const { whereSql, params } = this.buildSecurityAuditFilter(caller, query);
    const limit = Math.max(10, Math.min(200, Number(query.limit || 50)));
    const offset = Math.max(0, Number(query.offset || 0));

    const [items, countRows] = await Promise.all([
      this.db.query<any[]>(
        `SELECT a.id, a.event_type, a.severity, a.actor_user_id, a.actor_email,
                a.target_type, a.target_id, a.target_label, a.ip_address, a.user_agent,
                a.details_json, a.created_at
         FROM crm_security_audit_logs a
         WHERE ${whereSql}
         ORDER BY a.id DESC
         LIMIT ? OFFSET ?`,
        [...params, limit, offset],
      ),
      this.db.query<any[]>(
        `SELECT COUNT(*) AS total FROM crm_security_audit_logs a WHERE ${whereSql}`,
        params,
      ),
    ]);

    return {
      items: items || [],
      total: Number(countRows?.[0]?.total || 0),
      limit,
      offset,
    };
  }

  async exportSecurityAuditLogsCsv(caller: CrmAuthUser, query: Record<string, string>): Promise<string> {
    await ensureSecurityTables(this.db);
    const { whereSql, params } = this.buildSecurityAuditFilter(caller, query);
    const rows = await this.db.query<any[]>(
      `SELECT a.id, a.created_at, a.severity, a.event_type, a.actor_email,
              a.target_type, a.target_id, a.target_label, a.ip_address, a.user_agent, a.details_json
       FROM crm_security_audit_logs a
       WHERE ${whereSql}
       ORDER BY a.id DESC
       LIMIT 5000`,
      params,
    );

    const esc = (v: any) => {
      let str = String(v ?? '');
      if (/^\s*[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
      }
      return `"${str.replace(/"/g, '""')}"`;
    };
    const header = [
      'ID',
      'Timestamp',
      'Severity',
      'Event',
      'Actor Email',
      'Target Type',
      'Target ID',
      'Target Label',
      'IP Address',
      'User Agent',
      'Details',
    ].join(',');
    const lines = (rows || []).map((r) =>
      [
        r.id,
        r.created_at ? new Date(r.created_at).toISOString() : '',
        r.severity,
        r.event_type,
        r.actor_email,
        r.target_type,
        r.target_id,
        r.target_label,
        r.ip_address,
        r.user_agent,
        r.details_json,
      ]
        .map(esc)
        .join(','),
    );
    return [header, ...lines].join('\n');
  }
}
