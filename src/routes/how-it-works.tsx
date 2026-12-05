import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { Disclaimer } from "@/components/Disclaimer";
import { ArrowRight } from "lucide-react";

export const Route = createFileRoute("/how-it-works")({
  head: () => ({
    meta: [
      { title: "How MediGuide AI works — Simple steps to clearer health information" },
      {
        name: "description",
        content:
          "See how MediGuide AI turns your questions, symptoms and lab reports into plain-language, structured explanations that help you talk with your clinician.",
      },
      { property: "og:title", content: "How MediGuide AI works" },
      {
        property: "og:description",
        content:
          "Three simple steps: share what's on your mind, get a structured explanation, and walk into your appointment prepared.",
      },
    ],
  }),
  component: HowItWorks,
});

function HowItWorks() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">How it works</h1>
        <p className="mt-4 text-lg text-muted-foreground leading-relaxed">
          MediGuide AI is designed for real people — no medical training required. Here's what to
          expect when you use it.
        </p>

        <ol className="mt-10 space-y-8">
          {[
            {
              t: "Share what's on your mind",
              d: "Ask a question in plain language, describe a symptom, upload a lab result or start prepping for an appointment. You choose what to share — every profile field is optional.",
            },
            {
              t: "Get a structured, educational answer",
              d: "Every response includes a plain-language summary, general possibilities to discuss (labeled clearly as not a diagnosis), self-care suggestions when appropriate, when to seek medical care, questions to ask a clinician, and a disclaimer.",
            },
            {
              t: "Feel prepared for your clinician",
              d: "Save what matters, export a printable summary and walk into your visit with clear questions. MediGuide AI never replaces your clinician — it helps you talk to them.",
            },
          ].map((s, i) => (
            <li key={s.t} className="flex gap-4">
              <span
                aria-hidden
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-primary font-semibold text-primary-foreground"
              >
                {i + 1}
              </span>
              <div>
                <h2 className="text-xl font-semibold">{s.t}</h2>
                <p className="mt-2 text-muted-foreground leading-relaxed">{s.d}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-12">
          <Disclaimer />
        </div>

        <div className="mt-10">
          <Link
            to="/register"
            className="inline-flex h-12 items-center gap-2 rounded-lg bg-gradient-primary px-6 text-base font-medium text-primary-foreground shadow-elegant transition-transform hover:scale-[1.02]"
          >
            Create your account
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
