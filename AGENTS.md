# Earthfoam CRM — Security & Engineering Protocols (`AGENTS.md`)

All new features, endpoints, UI screens, and scripts in `/home/ubuntu/Eartthfoam-CRM` **must** adhere to these ISO/IEC 27001:2022 & OWASP ASVS security rules. Never bypass or weaken any of them.

---

## 1. Authentication, Sessions & Passwords
- **Session Cookies Only:** JWT sessions are stored in `ef_crm_session` (`HttpOnly`, `Secure` on HTTPS/prod, `SameSite=Lax`). Never store JWTs in `localStorage`, `sessionStorage`, or URL hashes (`#token=`).
- **Fail-Closed Secrets:** Always use `getRequiredJwtSecret(config)`. Never add hardcoded fallback secrets.
- **Password Policy & History:** All password creation/changes/resets must call `validatePasswordAgainstPolicy(pw, policy)` and `assertPasswordNotReused(...)` + `recordPasswordHistory(...)` from `backend/src/common/security.util.ts`.
- **Temporary Passwords:** Never allow admins to type or view a user's plaintext password. Generate temporary passwords with `generatePolicyCompliantTempPassword(policy)`, set `must_change_password = 1`, and email them via `sendSystemEmail`.
- **Mandatory Password Change Enforcement:** `JwtAuthGuard` blocks all endpoints except `/api/auth/me`, `/api/auth/password-policy`, `/api/auth/change-password`, and `/api/auth/logout` whenever `must_change_password === 1`.
- **Brute-Force & Device Alerts:** Preserve per-IP login rate limiting, `failed_login_attempts` / `locked_until` lockout checks, and `recordAndCheckDevice` unrecognized-device alerts.

---

## 2. Authorization, Division Isolation & Privacy
- **Guards Everywhere:** Every protected controller must use `@UseGuards(JwtAuthGuard, RolesGuard)` and explicit `@Roles(...)` or `@RequirePermission(module, minLevel)`.
- **Server-Side Visibility:** All company, contact, opportunity, email, search, duplicate-check, and AI queries must apply `buildCompanyVisibilityWhere` / `buildOpportunityVisibilityWhere` and never leak hidden/other-team/other-division records.
- **Admin-Hidden Emails:** Every email query (lists, threads, counts, attachments, global search, AI summaries, Copilot, and incoming mail sync) must apply `emailPrivacySql(user, alias)` and inherit `is_private = 1` on new replies.
- **No Privilege Escalation:** Division Admins must never create/modify `SUPER_ADMIN` accounts, grant `DIVISION_ADMIN`, or access other divisions.

---

## 3. Input Validation, Injection & XSS Prevention
- **SQL Safety:** Always use parameterized `?` placeholders (`DbService.query` / `execute`). Never interpolate user strings into SQL.
- **HTML & URL Sanitization:** Sanitize all rich HTML with `sanitizeRichHtml` (backend) and `sanitizeHtml` (frontend). Validate all external URLs (`website`, `linkedin`, AI links) with `sanitizeHttpUrl` / `parseStrictHttpUrl` (`http`/`https` only).
- **CSV / Excel Export Safety:** Guard CSV cells against formula injection (`=`, `+`, `-`, `@`, `\t`, `\r` prefixing with `'`).
- **Strict Enums:** Validate `role`, `customer_type`, `account_kind`, and `visibility` against allow-lists before saving.

---

## 4. Audit Logging & AI Usage Hygiene
- **Append-Only Audit Trail:** Log auth events, lockouts, policy edits, role/permission changes, user invites/resets, deletes, merges, email privacy toggles, and AI usage via `logSecurityEvent(db, ...)` (automatically redacting secrets).
- **AI Cost & Business-Intent Guardrails:** All AI calls must be on-demand (never automatic/background), gated by `reserveDailyTextAiQuota` / image quota locks, and validated with `validateAiBusinessIntent` to block off-topic/personal misuse while preserving legitimate business access.

---

## 5. Infrastructure & Deployment Rules
- **Never commit `.env`, private keys, or credentials** to git.
- **Never run `npm run build` locally** (GitHub Actions handles production builds and EC2 deployment on push to `main`). Always run `npx tsc --noEmit` in `backend` and `frontend` before pushing.
- **Listener & Firewall:** Keep NestJS bound to `127.0.0.1:4200` behind Nginx + CloudFront + AWS WAF.
