import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Lock, Mail, FileText, ArrowRight } from 'lucide-react';

const LAST_UPDATED = 'December 30, 2026';
const CONTACT_EMAIL = 'it@earthfoam.com';

const PublicShell: React.FC<{
  title: string;
  description: string;
  children: React.ReactNode;
}> = ({ title, description, children }) => {
  useEffect(() => {
    document.title = title;
    let meta = document.querySelector('meta[name="description"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'description');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', description);
  }, [title, description]);

  return (
    <div className="min-h-screen bg-surface flex flex-col">
      <header className="bg-white border-b border-border-subtle">
        <div className="max-w-4xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <Link to="/crm-service" className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-white border border-border-subtle p-1 flex items-center justify-center">
              <img
                src="/earthfoam-logo.png"
                alt="Earthfoam"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <div className="text-sm font-extrabold text-ink leading-tight">Earthfoam CRM</div>
              <div className="text-[10px] text-muted">Earthfoam (Pvt) Ltd</div>
            </div>
          </Link>
          <nav className="flex flex-wrap items-center gap-4 text-xs font-semibold text-body">
            <Link to="/crm-service" className="hover:text-brand-text">
              Overview
            </Link>
            <Link to="/privacy-policy" className="hover:text-brand-text">
              Privacy Policy
            </Link>
            <Link to="/terms-of-service" className="hover:text-brand-text">
              Terms of Service
            </Link>
            <Link
              to="/login"
              className="px-3 py-1.5 rounded-full bg-brand-solid text-white hover:bg-brand-hover transition-colors"
            >
              Sign In
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-8">{children}</main>

      <footer className="bg-white border-t border-border-subtle">
        <div className="max-w-4xl mx-auto px-4 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
          <div>
            <strong className="text-ink">Earthfoam CRM — Earthfoam (Pvt) Ltd</strong>
            <div>Support &amp; Privacy Inquiries: {CONTACT_EMAIL}</div>
          </div>
          <div className="flex items-center gap-4 font-semibold">
            <Link to="/crm-service" className="hover:text-ink">
              Overview
            </Link>
            <Link to="/privacy-policy" className="hover:text-ink">
              Privacy Policy
            </Link>
            <Link to="/terms-of-service" className="hover:text-ink">
              Terms of Service
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};

const PolicySection: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <section className="space-y-2">
    <h2 className="text-base font-extrabold text-ink">{title}</h2>
    <div className="text-xs leading-relaxed text-body space-y-2">{children}</div>
  </section>
);

export const CrmServiceHomePage: React.FC = () => (
  <PublicShell
    title="Earthfoam CRM — Customer & Pipeline Management"
    description="Earthfoam CRM is an internal B2B customer relationship and sales communication platform operated by Earthfoam (Pvt) Ltd."
  >
    <div className="space-y-6">
      <div className="bg-white border border-border-subtle rounded-2xl p-6 sm:p-8 shadow-sm space-y-4">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-bg text-brand-text text-[11px] font-bold">
          <ShieldCheck className="w-3.5 h-3.5" />
          Earthfoam (Pvt) Ltd · Authorized Business Platform
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-ink">Earthfoam CRM</h1>
        <p className="text-sm text-body leading-relaxed">
          Earthfoam CRM is a dedicated customer relationship, opportunity pipeline, and business
          communication platform used by authorized employees of Earthfoam (Pvt) Ltd across Export
          and Retail sales operations (<code>sales.earthfoam.lk</code> and{' '}
          <code>erp.earthfoam.lk</code>).
        </p>
        <p className="text-xs text-muted leading-relaxed">
          When authorized team members choose to sign in with Google or connect their work Gmail
          account via Google OAuth, Earthfoam CRM uses read-only Gmail access solely to match
          customer and prospect email threads against existing CRM accounts so sales teams maintain
          a shared, accurate communication history.
        </p>
        <div className="flex flex-wrap gap-2.5 pt-2">
          <Link
            to="/privacy-policy"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-brand-solid text-white text-xs font-bold hover:bg-brand-hover"
          >
            <FileText className="w-3.5 h-3.5" />
            Privacy Policy
          </Link>
          <Link
            to="/terms-of-service"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-border text-ink text-xs font-bold hover:bg-surface-muted"
          >
            Terms of Service
          </Link>
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-surface-muted text-ink text-xs font-bold hover:bg-border-subtle"
          >
            Go to Sign In
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-border-subtle rounded-xl p-5 space-y-2">
          <Lock className="w-5 h-5 text-brand-text" />
          <h2 className="text-sm font-bold text-ink">Consent-Based Google OAuth</h2>
          <p className="text-xs text-muted leading-relaxed">
            Access is restricted to authorized Earthfoam personnel and granted only after explicit
            Google OAuth consent. Users can revoke access at any time.
          </p>
        </div>
        <div className="bg-white border border-border-subtle rounded-xl p-5 space-y-2">
          <Mail className="w-5 h-5 text-brand-text" />
          <h2 className="text-sm font-bold text-ink">Business-Only Email Matching</h2>
          <p className="text-xs text-muted leading-relaxed">
            Synchronizes only emails matching registered CRM customer contacts or company domains.
            Unrelated personal or internal messages are ignored and not stored.
          </p>
        </div>
        <div className="bg-white border border-border-subtle rounded-xl p-5 space-y-2">
          <ShieldCheck className="w-5 h-5 text-brand-text" />
          <h2 className="text-sm font-bold text-ink">Google Limited Use Compliant</h2>
          <p className="text-xs text-muted leading-relaxed">
            Google user data is never sold, never used for advertising, and never used to train
            generalized AI or machine-learning models.
          </p>
        </div>
      </div>
    </div>
  </PublicShell>
);

export const PrivacyPolicyPage: React.FC = () => (
  <PublicShell
    title="Privacy Policy — Earthfoam CRM"
    description="Privacy Policy detailing Google OAuth data collection, usage, security, retention, and Google API Services Limited Use compliance for Earthfoam CRM."
  >
    <article className="bg-white border border-border-subtle rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
      <div className="border-b border-border-subtle pb-4 space-y-1">
        <p className="text-[11px] font-bold uppercase tracking-wider text-brand-text">
          Earthfoam (Pvt) Ltd · Earthfoam CRM
        </p>
        <h1 className="text-2xl font-extrabold text-ink">Privacy Policy</h1>
        <p className="text-xs text-muted">Last updated: {LAST_UPDATED}</p>
      </div>

      <PolicySection title="1. Overview & Scope">
        <p>
          This Privacy Policy explains how <strong>Earthfoam (Pvt) Ltd</strong> (&quot;Earthfoam&quot;,
          &quot;we&quot;, &quot;our&quot;) collects, uses, stores, and protects information when authorized users
          access <strong>Earthfoam CRM</strong> (available at <code>https://sales.earthfoam.lk</code>{' '}
          and integrated CRM services at <code>https://erp.earthfoam.lk</code>).
        </p>
        <p>
          Earthfoam CRM is an internal B2B customer relationship management application restricted to
          authorized employees and administrators. It is not a public consumer application.
        </p>
      </PolicySection>

      <PolicySection title="2. Google User Data & OAuth Scopes We Request">
        <p>
          When you choose to sign in with Google or connect your Gmail account, we request only the
          following Google OAuth permissions after your explicit consent:
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            <strong>Identity &amp; Profile (<code>openid</code>, <code>userinfo.email</code>, <code>userinfo.profile</code>):</strong>{' '}
            Your work email address, full name, and Google account identifier, used solely to
            authenticate your CRM user account and display your identity inside the application.
          </li>
          <li>
            <strong>Read-Only Gmail Access (<code>https://www.googleapis.com/auth/gmail.readonly</code>):</strong>{' '}
            Read-only access to message headers (sender, recipients, subject, date, message ID,
            thread ID), message body/snippets, and email attachment metadata/files <strong>only</strong>{' '}
            for emails whose participants or domains match an existing customer or prospect record in
            Earthfoam CRM.
          </li>
        </ul>
        <p>
          Emails that do not match a registered CRM customer contact or company email domain are
          automatically skipped and are <strong>not</strong> stored in the CRM database.
        </p>
      </PolicySection>

      <PolicySection title="3. How We Use Google User Data">
        <p>We use Google user data strictly to provide and operate Earthfoam CRM features:</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>Authenticating authorized Earthfoam users via 1-click Google Sign-In.</li>
          <li>
            Synchronizing customer and prospect email threads so assigned account holders and sales
            team members can view accurate account communication history.
          </li>
          <li>
            Recording last-interaction dates and linking business attachments (such as purchase orders,
            packing lists, and quotation sheets) to the relevant CRM company record.
          </li>
        </ul>
      </PolicySection>

      <PolicySection title="4. Google API Services User Data Policy (Limited Use Disclosure)">
        <p>
          Earthfoam CRM&apos;s use and transfer to any other app of information received from Google APIs
          will adhere to the{' '}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noreferrer"
            className="text-brand-text font-semibold underline"
          >
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements.
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            We <strong>do not</strong> sell, rent, or trade Google user data to any third party.
          </li>
          <li>
            We <strong>do not</strong> use Google user data for serving advertisements, marketing
            profiling, or data brokering.
          </li>
          <li>
            We <strong>do not</strong> use Google Workspace APIs or Gmail data to develop, improve,
            or train generalized artificial intelligence (AI) or machine-learning (ML) models.
          </li>
          <li>
            We <strong>do not</strong> allow humans to read Google user data except: (a) authorized
            Earthfoam CRM users viewing synced business customer threads permitted by their CRM
            role/team visibility settings, (b) with the user&apos;s affirmative consent for technical
            support, or (c) as required for security or compliance with applicable law.
          </li>
        </ul>
      </PolicySection>

      <PolicySection title="5. Data Storage, Security & Access Controls">
        <ul className="list-disc pl-5 space-y-1">
          <li>
            All traffic between your browser, Earthfoam CRM, and Google APIs is encrypted in transit
            using HTTPS/TLS.
          </li>
          <li>
            Google OAuth access and refresh tokens are encrypted at rest using AES-256 encryption
            before being stored in our database.
          </li>
          <li>
            CRM data is hosted on dedicated AWS infrastructure (<code>ap-southeast-1</code>) protected
            by firewall rules, role-based access controls (Super Admin, Division Admin, Manager,
            Sales Rep), and account-level visibility rules.
          </li>
          <li>
            Email attachments stored in our private Amazon S3 bucket are accessible only to
            authenticated, authorized CRM users via short-lived (5-minute) SigV4 presigned URLs.
          </li>
        </ul>
      </PolicySection>

      <PolicySection title="6. Data Retention, Revocation & Deletion">
        <p>
          We retain synced business communication records for as long as the associated customer or
          prospect account remains active in Earthfoam CRM for legitimate business record-keeping.
        </p>
        <p>You can stop synchronization and remove access at any time:</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            <strong>In Earthfoam CRM:</strong> Go to <em>Settings → Email &amp; Signature</em> and
            disconnect your connected Gmail account (which deactivates sync and clears active sync
            credentials).
          </li>
          <li>
            <strong>In Google Account:</strong> Visit{' '}
            <a
              href="https://myaccount.google.com/permissions"
              target="_blank"
              rel="noreferrer"
              className="text-brand-text font-semibold underline"
            >
              https://myaccount.google.com/permissions
            </a>{' '}
            and revoke access for Earthfoam CRM.
          </li>
          <li>
            <strong>Deletion Requests:</strong> To request deletion of your user profile, stored OAuth
            tokens, or synced email data, contact <strong>{CONTACT_EMAIL}</strong>. Verified requests
            are processed within 30 days.
          </li>
        </ul>
      </PolicySection>

      <PolicySection title="7. Contact Information">
        <p>
          If you have any questions about this Privacy Policy or how Google user data is handled,
          please contact:
        </p>
        <p>
          <strong>Earthfoam (Pvt) Ltd — IT &amp; CRM Administration</strong>
          <br />
          Email: <strong>{CONTACT_EMAIL}</strong>
        </p>
      </PolicySection>
    </article>
  </PublicShell>
);

export const TermsOfServicePage: React.FC = () => (
  <PublicShell
    title="Terms of Service — Earthfoam CRM"
    description="Terms of Service governing authorized business use of Earthfoam CRM."
  >
    <article className="bg-white border border-border-subtle rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
      <div className="border-b border-border-subtle pb-4 space-y-1">
        <p className="text-[11px] font-bold uppercase tracking-wider text-brand-text">
          Earthfoam (Pvt) Ltd · Earthfoam CRM
        </p>
        <h1 className="text-2xl font-extrabold text-ink">Terms of Service</h1>
        <p className="text-xs text-muted">Last updated: {LAST_UPDATED}</p>
      </div>

      <PolicySection title="1. Authorized Business Use">
        <p>
          Earthfoam CRM is provided exclusively for authorized employees, managers, and
          administrators of <strong>Earthfoam (Pvt) Ltd</strong>. By signing in or connecting a
          Google account, you confirm that you are authorized to access company CRM records and to
          connect your assigned business email account.
        </p>
      </PolicySection>

      <PolicySection title="2. Google Account Integration & User Consent">
        <p>
          Connecting a Google account via Google OAuth is voluntary and occurs only after you review
          and approve the requested permissions. You may disconnect your Google account inside the
          CRM or revoke permissions at any time through your Google Account settings.
        </p>
      </PolicySection>

      <PolicySection title="3. Acceptable Use & Confidentiality">
        <ul className="list-disc pl-5 space-y-1">
          <li>
            You must keep your login credentials confidential and not share account access with
            unauthorized individuals.
          </li>
          <li>
            You may use customer, prospect, opportunity, and email data solely for legitimate
            Earthfoam sales, account management, and customer support operations.
          </li>
          <li>
            Automated scraping, unauthorized bulk export, or attempting to bypass team/country
            visibility controls is strictly prohibited.
          </li>
        </ul>
      </PolicySection>

      <PolicySection title="4. Data Ownership & Privacy">
        <p>
          All CRM business records remain the property of Earthfoam (Pvt) Ltd. Handling of Google
          user data is governed by our{' '}
          <Link to="/privacy-policy" className="text-brand-text font-semibold underline">
            Privacy Policy
          </Link>
          .
        </p>
      </PolicySection>

      <PolicySection title="5. Suspension & Termination">
        <p>
          Earthfoam IT administrators may suspend or revoke CRM access immediately upon role change,
          termination of employment, or suspected unauthorized activity.
        </p>
      </PolicySection>

      <PolicySection title="6. Contact">
        <p>
          For questions regarding these Terms of Service, contact{' '}
          <strong>{CONTACT_EMAIL}</strong>.
        </p>
      </PolicySection>
    </article>
  </PublicShell>
);
