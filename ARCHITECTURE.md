# Earthfoam CRM — Architecture & Product Blueprint

A dedicated, Copper-inspired CRM loosely coupled to the Earthfoam ERP (`hexsys`). Designed for fast sales execution, zero ERP database bloat, clean **Prospect → Sample → Customer** lifecycle promotion, 4-tier role & geographic access control, and unified Gmail (`@earthfoam.com`) + IceWarp IMAP (`@earthfoam.lk`) email syncing.

---

## 1. UI / UX Design Principles (Copper / Attio / Pipedrive Inspired)

1. **Clutter-Free Workspace Shell**
   - Collapsible left navigation rail: **Dashboard (Global Map)**, **Companies**, **People**, **Opportunities**, **Email Lists & Campaigns**, **Tasks**, **Settings**.
   - Top bar: Global **`Cmd+K` / `Ctrl+K`** command search (Companies, People, Opportunities, Email Subjects), **Division Switcher** (`All` / `Export` / `Local` for `SUPER_ADMIN`), quick **`+ Add`** button, and user profile.
2. **Global Map Dashboard (`crm_countries.alpha3`)**
   - Interactive world map (seeded from `hexsys.continent`) showing **Customers (`Current / Sample / Potential`)**, **Open Opportunities**, **Pipeline Value (USD)**, and **Weighted Forecast (USD)** by Region, Subregion, or Country.
   - Clicking any country or region drills straight into the filtered Companies / Opportunities view.
3. **User-Customizable Data Tables (`Companies`, `People`, `Opportunities`)**
   - **Edit Columns Popover**: Searchable checklist to **show/hide** columns + drag handles (`⋮⋮`) to **reorder** columns.
   - **Multi-Column Filtering**: Filter by **Division (`Export` / `Local`)**, **Region**, **Subregion**, **Country**, **Customer Type**, **Team**, **Sales Person**, **Account Holder**, and **Contact Role**.
   - **Sticky Primary Column & Row Density**: Company/Deal name stays pinned on the left; `Compact | Comfortable | Spacious` density toggle.
   - **Per-User Persistence**: Column order, hidden columns, density, and saved filters persist per user in `crm_user_view_prefs`.
4. **Drag-and-Drop Kanban Pipeline (`Opportunities`)**
   - Instant **`[ Table | Kanban ]`** toggle sharing the exact same active filters.
   - **Stage Headers**: Stage name, deal count, total value (USD-normalized), and weighted forecast (`SUM(amount_usd × win_probability / 100)`).
   - **Compact Deal Cards**: Deal/Company name, Amount + Currency badge (`USD` default for Export, `LKR` default for Local), Win %, Expected Close Date (red when overdue, amber when closing soon), and Owner avatar.
5. **Slide-Over Detail Drawer & Multi-Rep Email Timeline**
   - Clicking any row or Kanban card opens a right-side **Slide-Over Drawer** (45–60% width on desktop, full-screen on mobile; `Esc` to close) with inline click-to-edit properties.
   - **Emails Tab (Anti-Jumble Design)**:
     - Grouped by conversation thread (`thread_key`), newest first, showing participating rep badges (`Ila`, `Bhanu`, `Pulsi`), customer contact, message count, and 📎 attachment indicator.
     - Top **Rep Filter Pills** (`All Reps`, `Ila`, `Bhanu`, ...), keyword search (e.g. `"price"`, `"quote"`), and `Has Attachments` toggle.
     - Accordion inside each thread: older replies collapsed to 1 line; latest 1–2 messages expanded with quoted chains stripped.
     - **Pin Key Emails (`is_pinned`)**: Pin approved price quotes or specs to the top of the customer's Emails tab so every rep stays in the same pricing lane.
6. **Progressive, Zero-Bloat Forms & Mobile Compatibility**
   - **Exhibition / Quick-Add Person**: Only requires `Name`, (`Email` or `Phone`), `Country`, and `Lead Source` (`company_id = NULL`).
   - **Create Potential Customer**: Auto-creates an initial Opportunity; `erp_company_id` (`3 = Export`, `7 = Local`) is auto-stamped from the user's division.
   - **Promote to ERP Modal**: Only asks for ERP-required fields at promotion time.
   - **Responsive**: Full-width drawer on mobile, horizontal Kanban scroll with touch drag handles, and sticky primary table column.

---

## 2. Confirmed Tech Stack

### Frontend (`earthfoam-crm-web`)
| Layer | Choice | Why |
|---|---|---|
| **Core** | **React 18 + Vite + TypeScript** | Fast dev/build, strict type safety across API DTOs and forms |
| **Styling & UI** | **Tailwind CSS + shadcn/ui** (Radix Primitives) | Lightweight, zero runtime CSS overhead, full ownership of drawers/popovers/command palette; themed with **Manrope** font |
| **Data Tables** | **TanStack Table v8** | First-class headless `columnOrder`, `columnVisibility`, column pinning, sorting, and filtering |
| **Drag & Drop** | **`@dnd-kit/core` + `@dnd-kit/sortable`** | Powers both **Kanban pipeline cards** and **column reordering**, with touch + keyboard accessibility |
| **Server State** | **TanStack Query (React Query)** | Caching, optimistic Kanban stage moves, background refetching |
| **Client UI State** | **Zustand** | Active drawer stack, `Cmd+K` palette, view/filter UI state |
| **Forms & Validation** | **React Hook Form + Zod** | Fast inline validation matching backend DTO rules |
| **Rich Email Editor** | **TipTap** (ProseMirror) | Styled HTML bulk campaigns, inline images, merge tags (`{{first_name}}`), and per-user signatures |
| **World Map** | **`react-simple-maps` + `world-atlas`** | Lightweight interactive choropleth/bubble map keyed by `crm_countries.alpha3` |
| **Icons & Dates** | **Lucide React** + **`date-fns`** | Crisp outline icons and consistent date formatting |

### Backend (`earthfoam-crm-api`)
| Layer | Choice | Why |
|---|---|---|
| **Framework** | **NestJS + TypeScript + TypeORM** | Matches existing Earthfoam backend expertise |
| **Database** | **Dedicated MySQL 8 (`earthfoam_crm`)** | Completely isolated from ERP `hexsys`; GM-IT-friendly flat tables (no JSON blobs for business data) |
| **Google Auth & Sync** | **`googleapis`** (OAuth 2.0 + Gmail `historyId`) | Fast incremental email sync without re-scanning 3 days of inbox |
| **IceWarp Sync (`@earthfoam.lk`)** | **`imapflow`** | Standard IMAP incremental `UID` sync for local team mailboxes |
| **Attachments & Bulk Email** | **AWS S3** + **AWS SES** | Presigned attachment URLs + bulk group campaigns via SES (`Reply-To` rep's email) |
| **Excel Import / Export** | **`exceljs`** | Imports `Canada - CRM.xlsx` format sheets and exports filtered email lists |

---

## 3. Core Domain Architecture & Access Control

### 3.1 Invite-Only Auth & Division Assignment
- No public self-registration. Admins invite users in CRM Settings and set **Division** (`3 = Export`, `7 = Local`, or `NULL = Both` for Super Admins), **Role**, and **Teams**.
- **`@earthfoam.com` (Google Workspace)**: Sign in with Google SSO.
- **`@earthfoam.lk` (IceWarp) or external agents**: Email + Password (Argon2/bcrypt hash via invite link).

### 3.2 4-Tier Role Hierarchy & Customer-Side Visibility
| Role | Scope | Access |
|---|---|---|
| **`SUPER_ADMIN`** *(CEO, GM IT)* | Export (`3`) + Local (`7`) | Global access across all divisions, teams, regions, private records, and admin settings |
| **`DIVISION_ADMIN`** *(Export / Local Admin)* | Assigned Division (`3` or `7`) | Full access to all records and teams within their division |
| **`MANAGER`** *(e.g. future US Regional Manager)* | Assigned Team(s) + `managed_regions` / `managed_countries` | Access to all records in their team(s) or geographic scope (including reps' `PRIVATE` records) |
| **`REP`** *(Sales Person / Account Holder)* | Division + Team(s) | `ALL` (in division), their `TEAM`s, `INDIVIDUALS` shared via `crm_company_access`, plus any record where they are Creator / Sales Person / Account Holder |

- **Customer-Side Visibility Modes**: `ALL` (Everyone in division), `TEAM` (Specific Team(s)), `INDIVIDUALS` (Specific People), `PRIVATE` (Assigned only).
- **Always-Visible Rule**: `created_by`, `sales_person_id`, and `account_holder_id` never lose access to a customer they brought in or manage, even when visibility is `PRIVATE`.

### 3.3 2-Step ERP Promotion & Sample Tracking
```
Potential Customer (CRM only, erp_customer_id = NULL)
   │  (Creating a Potential Customer auto-creates an initial Opportunity)
   ├──► Sample Customer (ERP API creates Sample Customer in custsup → stores erp_customer_id)
   │        │  CRM shows read-only ERP Sample status (samplehd / sampleDispatch)
   │        └──► Current Customer (upgrades existing custsup record in-place, keeps same erp_customer_id)
   │
   └──► Current Customer (direct promotion → creates Customer in custsup → stores erp_customer_id)
```

### 3.4 End-to-End Validations (Frontend Zod + Backend NestJS + DB)
- **Companies & Contacts**:
  - Normalized name duplicate check on create; unique `(erp_company_id, erp_customer_id)`; no duplicate contact emails within the same company.
  - Strict email normalization (`trim().toLowerCase()`); block public domains (`gmail.com`, `yahoo.com`, `hotmail.com`, `outlook.com`) and internal domains (`earthfoam.com`, `earthfoam.lk`) in `crm_companies.email_domains` (allowed on `crm_contacts.email`).
  - `country` validated against `crm_countries` (auto-fills `region` & `subregion`).
  - Standalone exhibition contact (`company_id = NULL`) requires `full_name` + (`email` OR `phone`) + `country` + `lead_source`.
- **Opportunities**:
  - Must link to `company_id` or `contact_id`; `amount >= 0`; `win_probability` in `0..100`; `expected_close_date` required on open deals; `lost_reason` required when marked `LOST`.
- **Division & Visibility Enforcement**:
  - Non-`SUPER_ADMIN` users cannot read, create, or export records outside their `erp_company_id`. `TEAM` requires ≥1 team; `INDIVIDUALS` requires ≥1 user.
- **Bulk Campaigns**:
  - Auto-deduplicates recipients, excludes `do_not_email = 1` and `bounced = 1`, enforces attachment size cap (`10 MB`), and requires confirmation with exact recipient count.

---

## 4. Phased Delivery Roadmap

1. **Phase 1 — Foundation & Data Migration**: Provision `earthfoam_crm` (`schema.sql`), seed `crm_countries` from `hexsys.continent`, NestJS auth + visibility guards, `Canada - CRM.xlsx` + `custsup` importer, React + Tailwind + shadcn/ui shell with `Cmd+K`.
2. **Phase 2 — Core CRM Workspace**: Companies, People, Opportunities (`TanStack Table` customizable columns + `@dnd-kit` Kanban + Slide-Over Drawer + Exhibition Quick-Add + Global Map Dashboard).
3. **Phase 3 — Unified Email Sync & ERP Bridge**: Gmail `historyId` + IceWarp `imapflow` sync, threaded multi-rep email viewer + `is_pinned`, S3 attachments, ERP Sample/Customer promotion endpoints on `/home/ubuntu/api`.
4. **Phase 4 — Rich Bulk Campaigns & Exports**: Filter-to-campaign audience builder, `.xlsx` export, TipTap HTML composer + per-user signatures + AWS SES delivery.
