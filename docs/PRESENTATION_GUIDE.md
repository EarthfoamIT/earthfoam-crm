# Earthfoam CRM — Management Presentation & System Documentation

**Live Demo URL:** `https://sales.earthfoam.lk`  
**Repository:** `EarthfoamIT/earthfoam-crm` (Automated CI/CD on push to `main`)  
**Scope:** Dedicated Export & Retail CRM loosely coupled to Earthfoam ERP (MySQL + HMAC-SHA256 Bridge)

---

## 1. Demo Credentials (For Tomorrow's Walkthrough)

| Role | Email | Password | What It Demonstrates |
| :--- | :--- | :--- | :--- |
| **Super Admin** (CEO / GM IT) | `admin@earthfoam.com` | `Admin@1234` | Global visibility across **Earthfoam (Export)** & **Earthfoam (Retail)**, division switcher, user/team access management, ERP sync |
| **Sales Rep** (Export) | `demo.rep@earthfoam.com` | `Demo@1234` | Scoped visibility — sees only assigned countries/regions, teams, or individual accounts |

> **1-Click Google Sign-In:** Also available on the login screen for `@earthfoam.com` Google Workspace accounts (IceWarp `@earthfoam.lk` users sign in via email/password or invited credentials).

---

## 2. Everything Built So Far (Feature Inventory)

### A. Executive Dashboard & Forecasting (`/`)
- **4 Top KPI Cards:** Total Accounts (Current / Sample / Potential), Open Opportunities, Pipeline Value (USD), and **Likely to Win (≥ 70%)** (high-confidence deal total & count).
- **Interactive Global CRM Map:** Uniform brand-colored world map with **Accounts / Potential / Current / Pipeline $** metric tabs, **+ / - / Reset** zoom buttons, **Pinch / Ctrl+Scroll** map-only zoom (does not zoom the browser page), drag-to-pan, and click-a-country drill-down.
- **Expected Wins by Close Month:** Month-wise open deal forecast comparing **Total Pipeline** vs **Likely to Win (≥ 70%)** plus **Avg Win %** per month. Clicking a month opens a **Closing Deals Modal**; clicking any deal jumps straight to that opportunity.
- **Pipeline by Stage:** Open deal counts and USD totals per pipeline stage.
- **Accounts Breakdown (By Region / By Country toggle):** Moved below the forecast row with a 1-click toggle and direct drill-down into filtered Companies.

### B. Companies & Prospects (`/companies`)
- **Division Separation:** Cleanly labeled **Earthfoam (Export)** and **Earthfoam (Retail)** (no developer IDs).
- **Lifecycle & ERP Promotion:** `POTENTIAL` → `SAMPLE` → `CURRENT` (or `POTENTIAL` → `CURRENT`), syncing confirmed customers cleanly to the ERP without duplicating contacts or email history.
- **Multi-Contact Creation & Role Tagging:** Add multiple contact persons (with roles like `Buyer`, `Owner`, `Logistics`, `Finance`) while creating a company; enforces **Email OR Phone mandatory** on every contact.
- **90%+ Duplicate Checker:** Live Levenshtein similarity warning showing existing matching companies and similarity percentage before creating a duplicate.
- **Sample Excel Download & Bulk Import:** Downloadable template (`Earthfoam_CRM_Import_Template.xlsx`) supporting companies + primary contacts in one sheet.
- **Excel-Style Column Filters, Reordering & Sticky Headers:** Drag-and-drop column reordering, column show/hide, sticky headers, pagination (`50 / 100 / 250 / Show All`), bidirectional toolbar ↔ column-header filtering, and **Last Interacted / Interactions / Interactive Days / Inactive Days** tracking (`dd/MM/yyyy` globally).
- **Multiple Domains & Granular Visibility:** Multiple email domains per company (`@domain.com`), separate **Sales Person** & **Account Holder** fields, and **Everyone / Teams & People / Private** visibility.

### C. People & Exhibition Quick-Add (`/people`)
- **Add Person (with optional Company & Role):** Standalone contact creation or link to an existing company.
- **Exhibition Quick-Add:** Onboard exhibition/trade-show leads immediately with personal details even before they have a registered company.

### D. Opportunities Kanban & Follow-Ups (`/opportunities`, `/tasks`)
- **Instant Drag-and-Drop Kanban + Table View:** Smooth card movement between stages (Lost stage prompts for Lost Reason), **Days in Stage** badge (with 15-minute accidental-revert guard), default **USD** with currency selector, and **Expected Close Date**.
- **Opportunity-First Follow-Ups & Timeline:**
  - Log Calls, Meetings, or Email/WhatsApp/Notes, or schedule Follow-Up Tasks linked directly to the deal (mirrored in `/tasks` **Follow-Ups** queue).
  - **Timeline Filters (`All`, `Stage Changes`, `Follow-ups`, `Notes`)** with color-coded icons.
  - **Inline Stage-Change Notes (`+ Add note` / `Edit note`):** Add or edit context directly on any Stage Change entry inside the Timeline.

### E. Customer Emails & S3 Attachments (`/emails`)
- **Shared Account Email Visibility:** Dedicated split-pane reader (with mobile **← Back to Conversations** view) showing all reps' synced emails for an account so anyone with access sees prior pricing/terms before replying.
- **Filters & Pinning:** Filter by Company, Rep, Search text, **Pinned Only**, or **Attachments**.
- **Real S3 Attachments:** Presigned AWS S3 URLs (`RFC 3986` SigV4) open PDFs, Excel quotation sheets, and images directly in a new tab.

### F. Email Lists, Campaigns & Exports (`/campaigns`)
- **Multi-Select Targeting:** Filter by **Region, Country, Customer Type, Contact Role, or Primary Contact Only**.
- **Rich Email Composer + File Attachments + Inline Signature:** Send targeted bulk campaigns (e.g., Chinese New Year for China, new product launch for Asia Pacific) with rich formatting, PDF/file attachments, and an inline **Edit Signature** modal.
- **Excel Export:** Export filtered contact lists cleanly for external mailings.

### G. Teams, Dual-Way Access & Settings (`/settings`)
- **3 Clean Tabs:** `Users & Teams`, `Email & Signature`, and `ERP Sync` (no developer/API jargon).
- **Teams & Dual-Way Access Control:** Assign users to **Teams**, **Managed Regions**, and **Managed Countries** (multi-select). Users automatically gain access via any matching rule (Account Holder, Sales Person, Team, Managed Country/Region, or Individual).
- **View Access Audit Modal:** Inspect the exact regions, countries, and accounts a user can see and *why* (e.g. `US Team`, `Managed Country`, `Account Holder`).
- **1-Click Copy Invite Message:** Generates a clean onboarding message with login link and credentials.

### H. Smart `Cmd+K` / `Ctrl+K` Command Palette & Mobile Readiness
- **Command Palette:** Shows **Recent Items** and **Quick Actions** on open; searches Companies, People, Opportunities, **Customer Emails**, and **Countries/Regions** with **typed match highlights** and full **`↑` / `↓` / `Enter` / `Esc`** keyboard navigation.
- **Mobile-Presentable Web UI:** Responsive header with division switcher, mobile slide-over navigation, master-detail mobile email reader, snap-scroll Kanban, and responsive modals (bridging until the dedicated **Phase 2 Mobile App** for field reps to add people/companies and read emails on the go).

---

## 3. Tomorrow's Live Demo Script (8 Steps, ~12 Minutes)

1. **Dashboard Overview (`/`)**
   - Show the 4 KPI cards (highlight **Pipeline Value** vs **Likely to Win ≥ 70%**).
   - Zoom/pan the **Global CRM Map** and switch tabs (`Accounts` → `Potential` → `Pipeline $`).
   - Scroll to **Expected Wins by Close Month**, click **Jan 2027**, inspect the deals & Win %, and click one deal to jump straight into its Opportunity card.
2. **Opportunity Pipeline & Timeline (`/opportunities`)**
   - Drag a deal card to the next stage (instant move), open it, and demonstrate **`+ Add note`** on the Stage Change entry + logging/scheduling a Follow-up.
3. **Companies, Duplicate Guard & Excel Import (`/companies`)**
   - Click **New Company** and type an existing name (e.g. `Zedbed`) to trigger the **90%+ Duplicate Warning**.
   - Show **Sample Excel Download**, **Earthfoam (Export) / (Retail)** toggle, **Column Reordering**, and **Column-Header Filters**.
4. **Exhibition Quick-Add (`/people`)**
   - Show how a rep at a trade show can capture a person's contact details (`Email OR Phone`) even without a company yet.
5. **Customer Emails & S3 Attachments (`/emails`)**
   - Open an imported thread (e.g., `Replenishment PO - November` or `Updated Quotation Sheet_ Earthfoam`), show multiple reps' emails in one timeline, and click a **PDF/Excel attachment** to open it from S3.
6. **Targeted Campaigns & Export (`/campaigns`)**
   - Filter by Country (e.g. `Canada` or `China`) + Contact Role (`Buyer`), attach a PDF brochure, and preview **Edit Signature** inline.
7. **Smart `Cmd+K` / `Ctrl+K` Search**
   - Press `Ctrl+K`, type `latex` (shows matching Customer Emails with yellow/peach highlights) and `canada` (shows Country + Companies), arrow down and press `Enter`.
8. **Access Control & Phase 2 Vision (`/settings`)**
   - Open **View Access** on `demo.rep@earthfoam.com` vs Super Admin to prove visibility isolation.
   - Conclude with **Phase 2 Roadmap**: dedicated mobile app for field reps (add contacts/companies + read emails) and IceWarp / Google Workspace live send/sync cutover.

---

## 4. Diagram 1 — CRM Usage Flowchart

```mermaid
flowchart TD
    START(["Lead / Exhibition / Existing ERP Customer"]) --> ENTRY{"How does the lead enter?"}

    ENTRY -->|"Trade Show (No Company Yet)"| EXH["People: Exhibition Quick-Add<br/>(Name + Email or Phone)"]
    ENTRY -->|"Bulk Sheet"| IMP["Companies: Sample Excel Import<br/>(Company + Contacts)"]
    ENTRY -->|"Manual Entry"| DUP["Companies: Create + Live 90%<br/>Duplicate Similarity Check"]
    ENTRY -->|"Synced Customers"| ERP_IN["ERP Bridge Sync<br/>(Deduplicated Export & Retail)"]

    EXH -->|"Later Linked"| PROSPECT["Account Status: POTENTIAL<br/>(Visibility: Everyone / Teams & People / Private)"]
    IMP --> PROSPECT
    DUP --> PROSPECT
    ERP_IN --> CURRENT["Account Status: CURRENT"]

    PROSPECT -->|"Request Sample"| SAMPLE["Promote to SAMPLE<br/>(ERP Sample Dispatch Linked)"]
    PROSPECT -->|"Direct Order"| CURRENT
    SAMPLE -->|"Sample Approved"| CURRENT

    PROSPECT --> OPP["Create Opportunity<br/>(USD Default, Win %, Expected Close Date)"]
    SAMPLE --> OPP
    CURRENT --> OPP

    OPP --> KANBAN["Kanban Pipeline & Follow-Ups<br/>(Drag Stages, Stage Notes, Call/Meeting Tasks)"]
    KANBAN -->|"Win % >= 70%"| FORECAST["Dashboard: Monthly Likely-to-Win<br/>Forecast & Global Map"]
    KANBAN -->|"Closed Won"| CURRENT

    PROSPECT -.-> EMAILS["Customer Emails & Campaigns<br/>(Shared Rep Threads, S3 Attachments,<br/>Region/Country Bulk Campaigns)"]
    SAMPLE -.-> EMAILS
    CURRENT -.-> EMAILS
```

---

## 5. Diagram 2 — System Architecture Diagram

```mermaid
flowchart LR
    subgraph CLIENTS["Clients"]
        WEB["Desktop & Mobile Browser<br/>(React 18 + Vite + Tailwind)"]
        MOB["Phase 2 Mobile App<br/>(Planned: Contacts & Emails)"]
    end

    subgraph EDGE["AWS Edge & Reverse Proxy"]
        R53["Route 53 DNS<br/>(sales.earthfoam.lk)"]
        NGINX["Nginx + Let's Encrypt SSL<br/>(HTTPS Termination)"]
    end

    subgraph EC2["AWS EC2 (ap-southeast-1 · t3.small)"]
        SPA["Static Frontend Build<br/>(React SPA)"]
        API["NestJS Backend API<br/>(PM2 · Port 4200)"]
        DB[("MySQL 8 Database<br/>(CRM Tables + Daily Backup)")]
    end

    subgraph EXT["External Integrations & CI/CD"]
        ERP["Earthfoam ERP API<br/>(HMAC-SHA256 Bridge)"]
        S3["AWS S3 Bucket<br/>(SigV4 Presigned Attachments)"]
        MAIL["Google OAuth / Gmail &<br/>IceWarp IMAP/SMTP"]
        GHA["GitHub Actions CI/CD<br/>(Auto-Deploy on push to main)"]
    end

    WEB --> R53
    MOB -.-> R53
    R53 --> NGINX
    NGINX --> SPA
    NGINX -->|"/api/*"| API
    API --> DB
    API <-->|"Signed Sync & Promotion"| ERP
    API -->|"Presigned URLs"| S3
    API <-->|"OAuth / Email Sync & Campaigns"| MAIL
    GHA -->|"Build & Rsync + PM2 Reload"| EC2
```
