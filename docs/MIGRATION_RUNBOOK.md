# MediGuide AI — Supabase to Neon PostgreSQL + Better Auth Migration Runbook

This document covers data migration, verification, Vercel deployment environment setup, production cutover, and rollback procedures for moving MediGuide AI from Supabase to Neon PostgreSQL + Better Auth.

---

## 1. Prerequisites & Missing External Credentials

Before migrating production users or deploying to production, configure these external provider credentials:

1. **Email Delivery (Gmail SMTP — Free, Any Recipient — or Optional Resend Fallback)**
   - **Recommended (Gmail SMTP via Nodemailer):**
     - Enable **2-Step Verification** on the Google Account you want to send from.
     - Generate a 16-character **App Password** under **Google Account → Security → 2-Step Verification → App passwords**.
     - Set these server-side environment variables in `.env` (local) and **Vercel Project Settings → Environment Variables**:
       - `GMAIL_USER`: Your Gmail address (e.g. `yourname@gmail.com`)
       - `GMAIL_APP_PASSWORD`: Your 16-character Google App Password (never your regular Gmail password)
       - `EMAIL_FROM` _(optional)_: Defaults to `MediGuide AI <GMAIL_USER>`
       - `EMAIL_REPLY_TO` _(optional)_: Support address for replies
   - **Optional Resend Fallback** (only used if `GMAIL_USER` / `GMAIL_APP_PASSWORD` are unset):
     - Set `RESEND_API_KEY` and a verified-domain `EMAIL_FROM`. Note that Resend's `@resend.dev` test sender only delivers to the Resend account owner.

2. **Google OAuth (Continue with Google)**
   - In Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client IDs:
   - Add **Authorized redirect URIs**:
     - Local: `http://localhost:3000/api/auth/callback/google`
     - Production: `https://<your-production-domain>/api/auth/callback/google`
   - Set:
     - `GOOGLE_CLIENT_ID`
     - `GOOGLE_CLIENT_SECRET`

3. **Source Supabase Database Access (for Phase 5 User Data Migration)**
   - Supabase publishable/service keys over REST cannot export `auth.users.encrypted_password` or `auth.identities`.
   - In **Supabase Dashboard → Project Settings → Database → Connection string**, copy the **Direct** or **Session Pooler** PostgreSQL URI (using the `postgres` role) and pass it strictly in your local shell during migration as `SUPABASE_DATABASE_URL`. Never commit this URI.

---

## 2. Applying Drizzle Schema to Neon Production (When Approved)

The `development` branch (`br-divine-band-bst4pt8h`) already has migrations `0000_init_better_auth_and_mediguide.sql` and `0001_updated_at_triggers.sql` applied.

When ready to initialize Neon `production`:

1. Set `DATABASE_URL` and `DATABASE_URL_UNPOOLED` in a temporary shell pointing ONLY to Neon `production`.
2. Run:
   ```bash
   npx drizzle-kit migrate
   ```
3. Verify all 12 tables, 3 enums, indexes, foreign keys, and 3 `updated_at` triggers exist.

---

## 3. Migrating Users & Health Data (Idempotent)

The migration script `scripts/migrate-supabase-to-neon.mjs` preserves original UUIDs, email verification status, bcrypt (`$2*`) password hashes, Google OAuth links, profiles, user roles, chat sessions/messages, appointments, lab results, medication lookups, and audit logs.

- **Legacy passwords:** Supabase `$2a$`/`$2b$`/`$2y$` bcrypt hashes stored in `account.password` (`provider_id = 'credential'`) are verified directly by `src/lib/auth.ts` via `bcryptjs`. New signups and password resets use Better Auth's default scrypt hasher.
- **Google-only accounts:** Users without `encrypted_password` receive a `"user"` row and a `"google"` `"account"` row without a `"credential"` row, allowing seamless Google login (or password creation via Forgot Password).

### Step A: Dry Run (Reads only — zero writes)

```bash
SUPABASE_DATABASE_URL="postgresql://postgres:..." NEON_TARGET_DATABASE_URL="postgresql://neondb_owner:..." node scripts/migrate-supabase-to-neon.mjs --dry-run
```

### Step B: Test Migration on Neon Development Branch First

```bash
SUPABASE_DATABASE_URL="postgresql://postgres:..." NEON_TARGET_DATABASE_URL="<neon-dev-unpooled-url>" node scripts/migrate-supabase-to-neon.mjs --execute --confirm-target
```

### Step C: Verify Counts & Foreign-Key Integrity

```bash
SUPABASE_DATABASE_URL="postgresql://postgres:..." NEON_TARGET_DATABASE_URL="<neon-dev-unpooled-url>" node scripts/migrate-supabase-to-neon.mjs --verify
```

### Step D: Run Against Neon Production (Only During Approved Cutover Window)

To prevent accidental writes to production, `--execute` refuses any target other than the `development` branch (`ep-tiny-cake-bs6jznmm`) unless **both** `--allow-production` and `--confirm-production` are passed explicitly:

```bash
SUPABASE_DATABASE_URL="postgresql://postgres:..." NEON_TARGET_DATABASE_URL="<neon-prod-unpooled-url>" node scripts/migrate-supabase-to-neon.mjs --dry-run
SUPABASE_DATABASE_URL="postgresql://postgres:..." NEON_TARGET_DATABASE_URL="<neon-prod-unpooled-url>" node scripts/migrate-supabase-to-neon.mjs --execute --confirm-target --allow-production --confirm-production
SUPABASE_DATABASE_URL="postgresql://postgres:..." NEON_TARGET_DATABASE_URL="<neon-prod-unpooled-url>" node scripts/migrate-supabase-to-neon.mjs --verify
```

---

## 4. Required Vercel Production Environment Variables

Configure all of the following in **Vercel Project Settings → Environment Variables** (Production & Preview as appropriate):

| Variable                | Scope             | Notes                                                                                                       |
| ----------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`          | Server            | Neon **pooled** connection string (`-pooler...sslmode=require`)                                             |
| `DATABASE_URL_UNPOOLED` | Server / CLI      | Neon **direct** connection string (used for Drizzle migrations)                                             |
| `BETTER_AUTH_SECRET`    | Server            | 32+ byte random secret (`openssl rand -base64 32`) — distinct from dev                                      |
| `BETTER_AUTH_URL`       | Server            | Canonical HTTPS origin (e.g. `https://medi-guide-five.vercel.app`)                                          |
| `VITE_BETTER_AUTH_URL`  | Client (optional) | Usually leave unset or set to canonical origin so same-origin `/api/auth` works across preview & production |
| `GMAIL_USER`            | Server            | Gmail address for Nodemailer SMTP verification & password reset emails                                      |
| `GMAIL_APP_PASSWORD`    | Server            | 16-char Google App Password (requires 2-Step Verification)                                                  |
| `RESEND_API_KEY`        | Server (optional) | Optional Resend fallback API key when Gmail SMTP is unset                                                   |
| `EMAIL_FROM`            | Server (optional) | Sender header (defaults to `MediGuide AI <GMAIL_USER>`; required for Resend fallback)                       |
| `EMAIL_REPLY_TO`        | Server (optional) | Reply-To address for transactional auth emails                                                              |
| `GOOGLE_CLIENT_ID`      | Server            | Google OAuth 2.0 Client ID                                                                                  |
| `GOOGLE_CLIENT_SECRET`  | Server            | Google OAuth 2.0 Client Secret                                                                              |
| `GEMINI_API_KEY`        | Server            | Google Gemini API key (or `OPENAI_API_KEY`)                                                                 |
| `GEMINI_MODEL`          | Server (optional) | Defaults to `gemini-2.5-flash`                                                                              |
| `VITE_APP_URL`          | Public (optional) | Canonical URL for `sitemap.xml` & metadata                                                                  |

---

## 5. Safe Production Cutover Plan

1. Keep existing Supabase project running read-only during validation.
2. Provision production Vercel environment variables above (keeping `BETTER_AUTH_URL` set to production domain).
3. Put Supabase / production app in a brief write freeze (or run a final `--execute --confirm-target` delta just before DNS/deployment switchover).
4. Merge `migration/neon-better-auth` to `main` (only after approval) and deploy to Vercel.
5. Smoke test on production:
   - `GET /api/auth/ok` → `200 {"ok":true}`
   - Existing user login (legacy bcrypt + Google OAuth)
   - New signup + Resend email verification
   - Password reset flow
   - AI Assistant, Symptom Guidance, Medications, Lab Explainer, Appointments, Data Export, Settings

---

## 6. Rollback Plan

If any critical issue appears after cutover:

1. Promote the previous Supabase-backed Vercel deployment in **Vercel Dashboard → Deployments → Instant Rollback** (takes seconds; old `SUPABASE_*` production config remains intact until decommissioned).
2. No user data in Supabase was deleted or altered by the migration script (`SELECT`-only on source).
3. Note any records created exclusively on Neon after cutover before re-attempting migration.
