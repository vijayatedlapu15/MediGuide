import { createFileRoute } from "@tanstack/react-router";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms of Service — MediGuide AI" },
      {
        name: "description",
        content:
          "The terms that govern your use of MediGuide AI. Educational only — not a substitute for professional medical care.",
      },
      { property: "og:title", content: "Terms of Service — MediGuide AI" },
      {
        property: "og:description",
        content: "Read the MediGuide AI terms of service.",
      },
    ],
  }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Terms of Service</h1>
        <p className="mt-4 text-muted-foreground">
          By accessing or using MediGuide AI, you agree to use the platform strictly as a general
          educational health information and appointment preparation tool.
        </p>
        <div className="mt-8 space-y-6 text-sm text-muted-foreground leading-relaxed">
          <section>
            <h2 className="text-lg font-semibold text-foreground">Educational use only</h2>
            <p className="mt-2">
              MediGuide AI is intended for personal, non-commercial, educational use. It is not a
              medical device, does not establish a clinician-patient relationship, and does not
              diagnose, treat, cure, prescribe for, or prevent any disease.
            </p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-foreground">Emergencies</h2>
            <p className="mt-2">
              Never rely on MediGuide AI during a medical emergency. If you think you may have a
              medical or mental health emergency, call your local emergency services (such as 911,
              112, or 999) immediately.
            </p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-foreground">Your responsibilities</h2>
            <p className="mt-2">
              You are responsible for keeping your login credentials confidential, ensuring you have
              permission before entering information about someone else, and consulting a licensed
              clinician or pharmacist before acting on any health or medication information.
            </p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-foreground">No warranties</h2>
            <p className="mt-2">
              MediGuide AI is provided "as is" without warranties of any kind. AI-generated and
              OCR-extracted text may be incomplete or contain errors and should always be verified
              against original documents and clinical advice.
            </p>
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
