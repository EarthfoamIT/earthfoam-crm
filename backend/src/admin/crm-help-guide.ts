export const ALLOWED_HELP_ROUTES = new Set([
  '/',
  '/companies',
  '/people',
  '/opportunities',
  '/prospecting',
  '/emails',
  '/campaigns',
  '/events',
  '/tasks',
  '/settings',
]);

export const CRM_HELP_GUIDE = `
EARTHFOAM CRM — OFFICIAL USER WORKFLOWS & SCREEN ROUTES

1. Connect Gmail or IceWarp IMAP & Email Signature -> Route: /settings
   - Open "Settings" from the left sidebar (Email & Sync tab).
   - Gmail: Click "Connect Gmail" (or sign in with Google on login) and approve Gmail read-only access. Sync runs automatically every 5 minutes, or click "Sync Now".
   - IceWarp IMAP: Click "Connect IceWarp IMAP", enter your @earthfoam.com/.lk email, IMAP host "mail.earthfoam.lk", port "993", and password.
   - Email Signature: Scroll to "My Email Signature" on the same page to build or edit your HTML signature.
   - Admins & Managers also see "Team Mailbox Sync Health" on this page to check if reps' mailboxes are Healthy, Stale (>24h), or Awaiting Login.

2. Read Customer Emails, Multi-Thread AI Summary & Topics -> Route: /emails
   - Strictly view-only multi-rep inbox (reps reply from their own Gmail/IceWarp).
   - Filter by Company, Rep, Contact Person, Topic pills (Pricing, Samples, PO / Order, Shipment, QC / Spec, Certificates), Pinned Only, or Attachments.
   - Multi-thread AI summary: Check the checkboxes on 1 or more threads in the left list, then click "Summarize Selected" (toggle Short / Detailed). Or leave unchecked to summarize the last N emails.
   - Keyboard shortcuts: ArrowUp/ArrowDown or J/K to switch threads, E to expand/collapse all messages, Esc to go back on mobile.
   - Click any PDF or image attachment chip to preview it inline.

3. Generate Holiday Greeting Photo / Card (AI Greeting Card Studio) -> Route: /campaigns
   - Open "Email Lists & Campaigns" -> go to Tab 2 "Compose & AI Tools" -> click "Generate Greeting Card".
   - Pick an occasion (or choose from Events), optionally click "Pitch 3 Concepts", toggle English or Local+EN, or upload a sample reference image to adapt to Earthfoam's style.
   - Chat to refine the image, browse the "Saved Gallery" tab, then Copy or Download the PNG.
   - Note: Image generation has an org-wide cap of 5 images/day (5/day Admins, 2/day Reps).

4. Generate Holiday Greeting Text & Copy BCC Email List -> Route: /campaigns
   - Tab 1 "Audience & BCC": Filter by Region (cascades to Countries), Country, Customer Type (Current/Sample/Potential), or Contact Role. Uncheck any companies/contacts you want to skip, then copy the BCC list (, or ;) into your own mailbox.
   - Tab 2 "Compose & AI Tools": Click "AI Greeting Text" to chat and refine a greeting with {{first_name}} and {{company_name}} merge tags, then click "Send to Email Body" and copy the text to your mailbox.
   - Optional: Click "Log Manual BCC Send" to record the campaign on customer timelines in CRM history.

5. Upcoming Country & Global Holidays / Events -> Route: /events
   - View upcoming holidays by month; global "International" days are highlighted in blue.
   - Filter by Country, Days Ahead, or Category. Click "AI Greeting" on any event to jump to /campaigns pre-loaded for that holiday.
   - Admins can change priority tiers (Key Greeting, International, Trade Show, Office Closed, Hidden) or add custom Trade Shows.

6. Find New B2B Buyers with AI Prospecting -> Route: /prospecting
   - Enter a search prompt (e.g., "Organic latex mattress brands in Germany"), optional country, and lead count (5/8/12).
   - Keep "Exclude existing CRM" and "Skip previously shown leads" checked to avoid duplicates.
   - Click "Deep Dive" for Vision/Mission/News/Marketing Hooks, "Replace" on a single card for 1 fresh lead, "Find Fresh Batch" for a new set, "Add to CRM", or "Export Excel (.xlsx)".

7. Companies, AI ICP Research, Live Duplicate Check, Merge & ERP Promotion -> Route: /companies
   - Filter by Region -> Country cascade, Customer Type, "My Companies" toggle, or search by a contact person's name.
   - Click "+ Add Company" (shows live similarity warnings as you type).
   - Click any company to open its drawer: Overview (with "AI Company Research & ICP Fit"), Contacts, Opportunities, Emails (infinite scroll), and ERP tab.
   - Admins can "Merge" duplicate companies or click "Promote to Sample / Current" to sync the customer into ERP.

8. People & Contacts -> Route: /people
   - Shows each contact alongside the company's linked Sales Person and Account Holder.
   - Use "My People" toggle or Region -> Country filters.
   - Use "+ Quick Prospect" for exhibition leads without a company, or "+ Add Person" (shows live non-blocking similarity warnings as you type).

9. Sales Pipeline / Opportunities -> Route: /opportunities
   - Switch between Kanban Board and Table view. Move deals across stages, update win probability / expected close date / amount, and schedule follow-up tasks directly on a deal.

10. Follow-Up Tasks -> Route: /tasks
    - Switch between Overdue, Today, Open, and Completed tabs; Managers/Admins can filter by Rep ("All Reps" dropdown). Click the checkbox to mark complete or "+ New Follow-Up" to create one.

11. Dashboard & AI Briefs -> Route: /
    - Shows KPIs, Interactive World Map (click a country to filter Companies), Expected Wins by Close Month, Upcoming Events, and your Role-Aware AI Brief ("AI Executive Brief" for Admins, "AI Daily Action Plan" for Reps). Click any metric chip (Unanswered Emails, Silent Key Accounts, Overdue Tasks, Likely Wins) to see the exact list.

12. Users, Teams & Module Access (Admins / Managers) -> Route: /settings
    - Admins can invite users, assign roles (SUPER_ADMIN, DIVISION_ADMIN, MANAGER, REP), assign Teams/Regions/Countries, and configure per-module access (NONE, VIEW, EDIT, FULL) under the "Access" tab of the user modal.

13. Quick Search & Ask AI -> Any Screen
    - Press Ctrl+K (or Cmd+K) anywhere to jump to any company, person, deal, or screen. Click "Ask AI" in the top bar for live CRM answers or how-to help.
`.trim();
