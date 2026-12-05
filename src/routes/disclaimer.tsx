import { createFileRoute } from "@tanstack/react-router";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { Disclaimer, DISCLAIMER_TEXT } from "@/components/Disclaimer";

export const Route = createFileRoute("/disclaimer")({
  head: () => ({
    meta: [
      { title: "Medical Disclaimer — MediGuide AI" },
      {
        name: "description",
        content:
          "MediGuide AI provides general educational information only. It is not a substitute for professional medical advice, diagnosis or treatment.",
      },
      { property: "og:title", content: "Medical Disclaimer — MediGuide AI" },
      {
        property: "og:description",
        content:
          "Read our full medical disclaimer. MediGuide AI is educational only and never replaces a clinician.",
      },
    ],
  }),
  component: DisclaimerPage,
});

function DisclaimerPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Medical disclaimer</h1>
        <p className="mt-4 text-lg text-muted-foreground leading-relaxed">{DISCLAIMER_TEXT}</p>

        <div className="mt-8 space-y-6 text-sm text-muted-foreground leading-relaxed">
          <section>
            <h2 className="text-lg font-semibold text-foreground">Educational purpose only</h2>
            <p className="mt-2">
              MediGuide AI is a general educational tool. It does not diagnose conditions, recommend
              or prescribe medications, calculate dosages, or replace the judgment of a qualified
              healthcare professional. Any information provided — including from the AI assistant,
              symptom guidance, medication pages, or lab result explanations — is for general
              understanding only.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground">Not medical advice</h2>
            <p className="mt-2">
              Nothing shown in MediGuide AI should be treated as personalized medical advice. Always
              consult a licensed clinician for decisions about your health, treatment or
              medications. Do not delay seeking professional care because of something you read
              here.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground">Emergencies</h2>
            <p className="mt-2">
              If you or someone you know may be experiencing a medical emergency — including but not
              limited to severe chest pain, signs of stroke, severe breathing difficulty, major
              bleeding, loss of consciousness, severe allergic reaction, overdose, thoughts of
              self-harm, or abuse — call your local emergency number immediately. Do not use this
              app in place of emergency services.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold text-foreground">Accuracy and limitations</h2>
            <p className="mt-2">
              While we strive for accuracy, AI-generated information may be incomplete, out of date,
              or incorrect. Always verify important information with a qualified clinician or
              trusted medical source.
            </p>
          </section>
        </div>

        <div className="mt-10">
          <Disclaimer />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
