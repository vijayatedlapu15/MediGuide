import { createFileRoute } from "@tanstack/react-router";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — MediGuide AI" },
      {
        name: "description",
        content:
          "How MediGuide AI handles, stores, and lets you export or delete your account and health education records.",
      },
      { property: "og:title", content: "Privacy Policy — MediGuide AI" },
      {
        property: "og:description",
        content: "Read the MediGuide AI privacy policy. You control your data at all times.",
      },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Privacy Policy</h1>
        <p className="mt-4 text-muted-foreground">
          MediGuide AI is an educational healthcare information and appointment preparation
          platform. This policy explains clearly what data we store and how you control it.
        </p>

        <div className="mt-8 space-y-6 text-sm text-muted-foreground leading-relaxed">
          <section>
            <h2 className="text-lg font-semibold text-foreground">What we collect</h2>
            <p className="mt-2">
              We store your authentication email and display name, optional profile fields you
              choose to enter (age, sex), AI assistant conversations, symptom check prompts,
              medication lookup history, extracted text and summaries from lab reports you submit,
              and appointment preparation notes.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground">How your data is isolated</h2>
            <p className="mt-2">
              Account data is stored in a Neon PostgreSQL database protected by authenticated
              HTTP-only session cookies and strict server-side per-user ownership checks so
              authenticated users can only query, update, or delete their own records. Connections
              use HTTPS/TLS in transit. MediGuide AI is an educational tool and is not presented as
              a HIPAA-covered medical record system.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground">
              Lab reports &amp; third-party processing
            </h2>
            <p className="mt-2">
              Uploaded PDF and image lab reports are processed in your browser using PDF text
              extraction and OCR before text is sent to our server for analysis and saved to your
              account. When AI features are enabled by the site operator, your questions and
              submitted report text are sent server-side to the configured AI provider solely to
              generate educational explanations.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground">Consent for profile context</h2>
            <p className="mt-2">
              Optional profile details (age and sex) are never sent to the AI assistant unless you
              explicitly opt in via Settings and check the profile-context option for a
              conversation. You can revoke this consent at any time.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground">Export &amp; deletion rights</h2>
            <p className="mt-2">
              You can download a JSON export of all your saved data or permanently delete your saved
              conversations, labs, medication lookups, and appointment notes directly from your
              Settings page at any time.
            </p>
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
