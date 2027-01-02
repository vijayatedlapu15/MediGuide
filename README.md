# MediGuide AI

AI-powered healthcare education and appointment preparation platform.

> **Medical Disclaimer:** MediGuide AI provides general educational health information only. It does not diagnose conditions, prescribe medications, recommend dosage changes, or replace professional medical advice. In a medical emergency, call your local emergency number immediately.

## Key Features

- **Authentication & Privacy Controls:** Email/password registration and login via Better Auth, duplicate-account detection, Gmail SMTP / Resend email verification & password reset flows, Google OAuth support, HTTP-only session cookies, protected routes, JSON data export, and full account/health-data deletion.
- **AI Health Assistant:** Natural-language educational Q&A backed by server-side AI API calls (`GEMINI_API_KEY` or `OPENAI_API_KEY`), structured responses, plain-language explanations, safety triage, emergency red-flag detection, and persistent conversation history.
- **Guided Symptom Information:** Multi-step symptom intake wizard covering symptom selection, duration, severity, associated symptoms, and immediate emergency warning-sign escalation.
- **Medication Information:** Searches official U.S. FDA Drug Label (OpenFDA) and NLM RxNorm data for uses, side effects, precautions, and potential interactions, with lookup history and zero fabricated facts.
- **Lab Result Explainer:** Upload PDF, JPG, JPEG, or PNG lab reports (up to 10 MB) with PDF text extraction, Tesseract OCR for scanned documents/images, deterministic extraction of test names/values/units/reference ranges, and plain-language explanations without inventing missing values.
- **Appointment Preparation:** Organize health concerns, symptoms, medical history, medications, and lab notes into editable visit summaries and clinician questions, with professional PDF download and print support.

## Technology Stack

- **Framework:** React 19, TypeScript, TanStack Start & TanStack Router, TanStack Query
- **Styling:** Tailwind CSS v4, Radix UI / Lucide Icons, Sonner
- **Authentication & Database:** Better Auth (HTTP-only session cookies, legacy bcrypt + scrypt verification), Drizzle ORM, Neon Serverless PostgreSQL
- **Transactional Email:** Nodemailer + Gmail SMTP (primary, free for any recipient) with optional Resend fallback
- **Document & PDF Processing:** `pdfjs-dist`, `tesseract.js` (OCR), `jspdf` (PDF generation)
- **External Medical References:** OpenFDA Drug Label API, NLM RxNorm API, Google Gemini / OpenAI-compatible AI APIs

## Local Development

1. **Install dependencies** (requires Node.js 20.19+ or 22+):

   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your credentials:

   ```bash
   cp .env.example .env
   ```

3. **Apply Drizzle database migrations (against your Neon branch):**

   ```bash
   npx drizzle-kit migrate
   ```

4. **Run the development server:**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000) in your browser.

5. **Type-check, lint, test, and production build:**
   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run build
   ```

## Environment Variables

| Variable                | Scope             | Description                                                                   |
| ----------------------- | ----------------- | ----------------------------------------------------------------------------- |
| `DATABASE_URL`          | Server            | Neon PostgreSQL pooled connection string (`-pooler...sslmode=require`)        |
| `DATABASE_URL_UNPOOLED` | Server / CLI      | Neon PostgreSQL direct connection string (used for Drizzle migrations)        |
| `BETTER_AUTH_SECRET`    | Server            | 32+ byte random secret for Better Auth session signing & encryption           |
| `BETTER_AUTH_URL`       | Server            | Canonical app origin (`http://localhost:3000` locally, HTTPS in prod)         |
| `VITE_BETTER_AUTH_URL`  | Client (optional) | Optional explicit Better Auth base URL (defaults to current origin)           |
| `GMAIL_USER`            | Server            | Gmail address used for free Nodemailer SMTP verification & reset emails       |
| `GMAIL_APP_PASSWORD`    | Server            | 16-char Google App Password (requires 2-Step Verification on Google)          |
| `RESEND_API_KEY`        | Server (optional) | Optional Resend API key fallback when Gmail SMTP is not configured            |
| `EMAIL_FROM`            | Server (optional) | Sender address (defaults to `MediGuide AI <GMAIL_USER>`; required for Resend) |
| `EMAIL_REPLY_TO`        | Server (optional) | Reply-To address for transactional auth emails                                |
| `GOOGLE_CLIENT_ID`      | Server (optional) | Google OAuth 2.0 Client ID                                                    |
| `GOOGLE_CLIENT_SECRET`  | Server (optional) | Google OAuth 2.0 Client Secret                                                |
| `GEMINI_API_KEY`        | Server            | Google Gemini API key for AI Assistant (or use `OPENAI_API_KEY`)              |
| `GEMINI_MODEL`          | Server (optional) | Defaults to `gemini-2.5-flash`                                                |
| `OPENAI_API_KEY`        | Server (optional) | OpenAI-compatible API key (fallback if `GEMINI_API_KEY` is unset)             |
| `OPENAI_BASE_URL`       | Server (optional) | Defaults to `https://api.openai.com/v1`                                       |
| `OPENAI_MODEL`          | Server (optional) | Defaults to `gpt-4o-mini`                                                     |
| `VITE_APP_URL`          | Public (optional) | Canonical site URL for `sitemap.xml` and trusted origins                      |

## Architecture Overview

- **Authentication & Sessions (`src/lib/auth.ts`, `src/routes/api/auth/$.ts`):** Better Auth using Drizzle ORM (`user`, `session`, `account`, `verification`) with UUID primary keys, HTTP-only cookies, CSRF/Origin checks, dual `bcryptjs` + scrypt password verification, Gmail SMTP (with optional Resend fallback) verification/reset emails, and Google OAuth with trusted-provider account linking.
- **Database & Server Functions (`src/db/schema.ts`, `src/lib/*.functions.ts`):** All protected health data (`profiles`, `user_roles`, `chat_sessions`, `chat_messages`, `appointments`, `lab_results`, `medication_lookups`, `audit_log`) lives in Neon PostgreSQL (`@neondatabase/serverless`) behind `requireAuth` / `requireAdmin` server middleware with strict per-user `userId` scoping.

## Google OAuth Setup (Continue with Google)

Google Sign-In uses Better Auth's built-in Google social provider (`src/lib/auth.ts`) and requires `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `BETTER_AUTH_URL` on the server. When either credential is unset, Google Sign-In stays disabled with a clear status indicator while email/password authentication remains active.

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create a project.
2. Go to **APIs & Services -> OAuth consent screen**, configure your app name (`MediGuide AI`), user support email, and developer contact email (add your email under **Test users** while in Testing mode).
3. Go to **APIs & Services -> Credentials -> Create Credentials -> OAuth client ID** and choose **Web application**.
4. Under **Authorized JavaScript origins**, add:
   - Local development: `http://localhost:3000`
   - Production: `https://<your-production-domain>`
5. Under **Authorized redirect URIs**, add:
   - Local development: `http://localhost:3000/api/auth/callback/google`
   - Production: `https://<your-production-domain>/api/auth/callback/google`
6. Copy the **Client ID** and **Client Secret** into local `.env` (and your Vercel Environment Variables for production) as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, then restart the dev server.

## Data Migration & Vercel Deployment

See [docs/MIGRATION_RUNBOOK.md](docs/MIGRATION_RUNBOOK.md) for Supabase-to-Neon data migration, verification, Vercel environment configuration, cutover, and rollback procedures.
