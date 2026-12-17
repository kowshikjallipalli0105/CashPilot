# CashPilot — Every Rupee. In Control.

A production-ready financial management web application built with **Next.js App Router**, **TypeScript**, **Tailwind CSS**, **Supabase PostgreSQL + Auth + Row Level Security**, **Recharts**, **jsPDF**, and **ExcelJS** for managing a family AEPS & UPI digital service shop.

## Key Capabilities

- **Accurate Daily Profit Engine (`NUMERIC(14,2)`)**:
  - `Total Business Earnings = AEPS Commission + UPI Commission + Other Income`
  - `Net Profit = Total Business Earnings − Total Expenses − Total Losses`
  - Customer AEPS withdrawal/deposit volumes and UPI payment volumes are tracked for reference only and are **never** treated as business income.
  - Profit is never calculated from opening/closing account balance differences.
- **Automatic Opening Balance Carry-Forward**:
  - First-day setup captures initial balances for **Cash in Hand**, **Bank Account 1**, **Bank Account 2**, **UPI Account**, and **Other Accounts**.
  - Every subsequent day automatically loads `Opening Balance = Previous Finalized Business Day Closing Balance` (supporting weekends/holidays and never carrying forward unconfirmed drafts).
  - Prominent warning banner if a previous business day has not been finalized yet.
  - Admin historical closing corrections recalculate all subsequent opening balances consistently, show affected future records, require a reason, and preserve original values in immutable audit logs.
- **Multi-User Family Access & Real-Time Sync**:
  - Shared business workspace with **Admin** and **Member** roles protected by PostgreSQL Row Level Security.
  - Real-time updates across parents' and family devices via Supabase Realtime.
- **Night Closing, Account Reconciliation & Reports**:
  - Per-account expected vs. actual closing balance reconciliation (`Expected = Opening + Received − Paid`).
  - Inter-account transfers tracked separately without affecting profit.
  - Atomic, idempotent finalization (`finalize_daily_report` with PostgreSQL advisory lock) prevents duplicate finalizations or duplicate profit ledger postings.
  - Daily, Weekly, Monthly, Yearly & Custom Date Range reports with **PDF download**, **Excel export**, **Print layout**, and **Share** support.

---

## Project Structure

```text
├── src/
│   ├── app/
│   │   ├── page.tsx                # Main Financial Dashboard + Real-Time Sync
│   │   ├── openings/page.tsx       # Read-Only Morning Opening Balances
│   │   ├── earnings/page.tsx       # Daily AEPS, UPI & Other Income Summary
│   │   ├── expenses/page.tsx       # Expense Management & Excel Export
│   │   ├── losses/page.tsx         # Loss Management & Trends
│   │   ├── closing/page.tsx        # Night Closing, Transfers & Reconciliation
│   │   ├── accounts/page.tsx       # Accounts, History & Historical Corrections
│   │   ├── loans/page.tsx          # Bank, Gold & Personal Loans & Repayments
│   │   ├── reports/page.tsx        # Daily/Monthly/Yearly Reports, PDF/Excel/Print
│   │   ├── settings/page.tsx       # Family Team Invites, Settings & Audit Logs
│   │   ├── login/page.tsx          # Sign In
│   │   ├── signup/page.tsx         # Sign Up (auto-joins invited workspace)
│   │   ├── setup/page.tsx          # Guided Supabase Setup Page
│   │   └── auth/callback/route.ts  # Supabase Auth Callback
│   ├── components/
│   │   ├── app-shell.tsx           # Responsive Desktop Sidebar & Mobile Bottom Nav
│   │   ├── dashboard-charts.tsx    # Recharts Profit & Expense Visualizations
│   │   ├── theme-provider.tsx      # Light/Dark Mode Provider
│   │   ├── workspace-gate.tsx      # Day 1 Shop Setup Wizard & Auth Gate
│   │   ├── workspace-provider.tsx  # Shared Family Workspace Context
│   │   └── ui/                     # Reusable UI Components
│   ├── lib/
│   │   ├── export/reports.ts       # jsPDF & ExcelJS Report Exporters
│   │   ├── finance/
│   │   │   ├── date.ts             # Asia/Kolkata (IST) Date Utilities
│   │   │   ├── engine.ts           # Pure Financial Calculation Engine
│   │   │   ├── money.ts            # Decimal.js Exact INR Arithmetic & Formatting
│   │   │   ├── types.ts            # Domain TypeScript Types
│   │   │   └── __tests__/          # 12 Financial Scenario Tests (Vitest)
│   │   └── supabase/               # Browser, Server & Audit Helpers
│   └── proxy.ts                    # Next.js 16 Session Refresh & Route Protection
├── supabase/migrations/
│   ├── 0001_initial_schema.sql     # Tables, Indexes, Constraints, Profile Trigger
│   ├── 0002_rls_policies.sql       # Row Level Security & Finalized-Day Locks
│   ├── 0003_financial_functions.sql# Atomic RPCs (Carry-Forward, Finalize, Cascade)
│   ├── 0004_grants_and_fixes.sql   # Schema/Table/Function Grants & Profile Backfill
│   ├── 0005_loans_schema.sql       # Loans, Loan Payments & Atomic Repayment RPCs
│   ├── 0006_loans_direction_and_interest.sql # Loans Given Support & Counterparty Phone
│   └── 0007_account_type_aeps.sql  # Account Types: bank, aeps, cash, other
└── .env.example                    # Environment Variable Template
```

---

## 1. Supabase Setup

1. Create a free or pro project at [supabase.com](https://supabase.com).
2. In **Supabase Dashboard → SQL Editor**, execute the migration files in exact order:
   1. `supabase/migrations/0001_initial_schema.sql`
   2. `supabase/migrations/0002_rls_policies.sql`
   3. `supabase/migrations/0003_financial_functions.sql`
   4. `supabase/migrations/0004_grants_and_fixes.sql` *(for existing projects)*
   5. `supabase/migrations/0005_loans_schema.sql` *(for Loans & Liabilities tracking)*
   6. `supabase/migrations/0006_loans_direction_and_interest.sql` *(adds Loans Given by Shop Owner)*
   7. `supabase/migrations/0007_account_type_aeps.sql` *(updates account types to bank, aeps, cash, other)*
3. In **Authentication → Providers → Email**, ensure Email Signups are enabled.
   - *(Optional for easier family onboarding)*: Under **Authentication → Providers → Email**, disable "Confirm email" if parents want instant sign-in after creating their password, or configure your **Site URL** and **Redirect URLs** (`https://your-vercel-domain.vercel.app/auth/callback` and `http://localhost:3000/auth/callback`).
4. In **Database → Replication** (or Supabase Realtime), enable realtime broadcasts for `daily_reports`, `daily_service_summaries`, `transactions_for_expenses`, `loss_records`, and `daily_closings`.

---

## 2. Local Development

1. Copy `.env.example` to `.env.local` and fill in your Supabase keys:
   ```bash
   cp .env.example .env.local
   ```
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
   ```
   *(Never expose `SUPABASE_SERVICE_ROLE_KEY` to the frontend.)*

2. Install dependencies and run tests:
   ```bash
   npm install
   npm test
   ```

3. Start the development server:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

---

## 3. Vercel Deployment

1. Push this repository to GitHub / GitLab / Bitbucket.
2. Import the repository in **Vercel → Add New Project**.
3. Under **Environment Variables**, add:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. Click **Deploy**.
5. Copy your production Vercel URL and add `https://your-app.vercel.app/auth/callback` to **Supabase → Authentication → URL Configuration → Redirect URLs**.
