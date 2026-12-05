# MediGuide AI

AI-powered healthcare education and appointment preparation platform.

> **Medical Disclaimer:** MediGuide AI provides general educational health information only. It does not diagnose conditions, prescribe medications, recommend dosage changes, or replace professional medical advice. In a medical emergency, call your local emergency number immediately.

## Key Features

- **Authentication & Privacy Controls:** Email/password registration and login, duplicate-account detection, email confirmation & resend support, forgot-password & password-reset flows, Google OAuth support, protected routes, JSON data export, and full health-data deletion.
- **AI Health Assistant:** Natural-language educational Q&A backed by server-side AI API calls (`GEMINI_API_KEY` or `OPENAI_API_KEY`), structured responses, plain-language explanations, safety triage, emergency red-flag detection, and persistent conversation history.
- **Guided Symptom Information:** Multi-step symptom intake wizard covering symptom selection, duration, severity, associated symptoms, and immediate emergency warning-sign escalation.
- **Medication Information:** Searches official U.S. FDA Drug Label (OpenFDA) and NLM RxNorm data for uses, side effects, precautions, and potential interactions, with lookup history and zero fabricated facts.
- **Lab Result Explainer:** Upload PDF, JPG, JPEG, or PNG lab reports (up to 10 MB) with PDF text extraction, Tesseract OCR for scanned documents/images, deterministic extraction of test names/values/units/reference ranges, and plain-language explanations without inventing missing values.
- **Appointment Preparation:** Organize health concerns, symptoms, medical history, medications, and lab notes into editable visit summaries and clinician questions, with professional PDF download and print support.

## Technology Stack

- **Framework:** React 19, TypeScript, TanStack Start & TanStack Router, TanStack Query
- **Styling:** Tailwind CSS v4, Radix UI / Lucide Icons, Sonner
- **Backend & Database:** TanStack Start Server Functions, Nitro, Supabase Auth & PostgreSQL (with Row-Level Security)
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

3. **Run the development server:**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000) in your browser.

4. **Type-check, lint, and production build:**
   ```bash
   npx tsc --noEmit
   npm run lint
   npm run build
   ```

## Environment Variables

| Variable                        | Scope             | Description                                                          |
| ------------------------------- | ----------------- | -------------------------------------------------------------------- |
| `SUPABASE_PROJECT_ID`           | Server            | Supabase project reference ID                                        |
| `SUPABASE_URL`                  | Server            | Supabase project URL (`https://<id>.supabase.co`)                    |
| `SUPABASE_PUBLISHABLE_KEY`      | Server            | Supabase anon / publishable key                                      |
| `SUPABASE_SERVICE_ROLE_KEY`     | Server (optional) | Required only for full auth-user deletion and admin audit operations |
| `VITE_SUPABASE_PROJECT_ID`      | Client            | Public Supabase project ID                                           |
| `VITE_SUPABASE_URL`             | Client            | Public Supabase project URL                                          |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Client            | Public Supabase anon / publishable key                               |
| `GEMINI_API_KEY`                | Server            | Google Gemini API key for AI Assistant (or use `OPENAI_API_KEY`)     |
| `GEMINI_MODEL`                  | Server (optional) | Defaults to `gemini-2.5-flash`                                       |
| `OPENAI_API_KEY`                | Server (optional) | OpenAI-compatible API key (fallback if `GEMINI_API_KEY` is unset)    |
| `OPENAI_BASE_URL`               | Server (optional) | Defaults to `https://api.openai.com/v1`                              |
| `OPENAI_MODEL`                  | Server (optional) | Defaults to `gpt-4o-mini`                                            |
| `VITE_APP_URL`                  | Public (optional) | Canonical site URL for `sitemap.xml`                                 |

## Supabase Setup

1. Apply the SQL migrations in `supabase/migrations/` to your Supabase PostgreSQL database.
2. In **Supabase Dashboard → Authentication → URL Configuration**, set:
   - **Site URL:** your local (`http://localhost:3000`) or production Vercel URL
   - **Redirect URLs:** `http://localhost:3000/auth/callback`, `http://localhost:3000/reset-password`, and your production `/auth/callback` & `/reset-password` URLs.
3. (Optional) Enable Google OAuth under **Authentication → Providers → Google** with your Google OAuth Client ID and Secret.

## Vercel Deployment

1. Connect the repository to Vercel.
2. Add all required environment variables from `.env.example` in **Vercel Project Settings → Environment Variables**.
3. Use `npm run build` as the build command (Nitro outputs the production server bundle automatically; see `vercel.json` / Nitro preset configuration).
