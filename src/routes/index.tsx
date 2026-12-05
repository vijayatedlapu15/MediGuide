import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  MessageCircle,
  Stethoscope,
  Pill,
  FlaskConical,
  CalendarCheck,
  ShieldCheck,
  Lock,
  Sparkles,
  ChevronDown,
} from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { Disclaimer } from "@/components/Disclaimer";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "MediGuide AI — Clearer health information, when you need it" },
      {
        name: "description",
        content:
          "MediGuide AI helps you understand health information, explore symptoms, decode lab results and prepare for clinician visits. Educational only — never a diagnosis.",
      },
      {
        property: "og:title",
        content: "MediGuide AI — Clearer health information, when you need it",
      },
      {
        property: "og:description",
        content:
          "MediGuide AI helps you understand health information, explore symptoms, decode lab results and prepare for clinician visits. Educational only — never a diagnosis.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LandingPage,
});

const FEATURES = [
  {
    icon: MessageCircle,
    title: "AI Health Assistant",
    description:
      "Ask health questions in plain language. Get structured, educational answers with clear safety guidance.",
  },
  {
    icon: Stethoscope,
    title: "Symptom Guidance",
    description:
      "A guided walkthrough that helps you decide when to self-care, book an appointment or seek urgent care.",
  },
  {
    icon: Pill,
    title: "Medication Information",
    description:
      "General education on common medications — uses, side effects and questions to ask a pharmacist.",
  },
  {
    icon: FlaskConical,
    title: "Lab Result Explainer",
    description:
      "Upload a lab report and get plain-language explanations of what each value generally means.",
  },
  {
    icon: CalendarCheck,
    title: "Appointment Preparation",
    description:
      "Turn your concerns into a clear, printable summary and a list of questions for your visit.",
  },
];

const STEPS = [
  {
    n: "01",
    title: "Share what's on your mind",
    body: "Ask a question, describe symptoms, upload a lab report or start preparing for an appointment.",
  },
  {
    n: "02",
    title: "Get a structured explanation",
    body: "Receive a plain-language summary, general possibilities to discuss (not a diagnosis), self-care ideas when appropriate, and when to seek care.",
  },
  {
    n: "03",
    title: "Talk to your clinician with confidence",
    body: "Save what matters, export a summary and walk in prepared with clear questions to ask.",
  },
];

const FAQ = [
  {
    q: "Does MediGuide AI diagnose conditions?",
    a: "No. MediGuide AI is educational only. It never diagnoses, prescribes or replaces professional medical advice. Always talk to a qualified clinician for decisions about your health.",
  },
  {
    q: "Is my health information private?",
    a: "Your data is stored securely in your account. Sensitive profile details are only shared with the assistant when you explicitly consent. You can export or delete your data at any time from Settings.",
  },
  {
    q: "What if I have an emergency?",
    a: "If you may be experiencing an emergency — chest pain, stroke signs, severe breathing trouble, thoughts of self-harm, major bleeding or unconsciousness — call your local emergency number immediately. Don't rely on any app for emergency care.",
  },
  {
    q: "Can I use MediGuide AI for a family member?",
    a: "You can ask general educational questions on behalf of someone else. Please don't store another person's medical information in your account without their consent.",
  },
  {
    q: "What languages are supported?",
    a: "The MediGuide AI interface is currently in English.",
  },
];

function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />

      <main id="main" className="flex-1">
        {/* HERO */}
        <section className="relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-hero" aria-hidden />
          <div className="relative mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-28 lg:py-36">
            <div className="mx-auto max-w-3xl text-center">
              <span className="inline-flex items-center gap-2 rounded-full border bg-background/70 px-3 py-1 text-xs font-medium text-muted-foreground backdrop-blur">
                <Sparkles className="h-3.5 w-3.5 text-secondary" aria-hidden />
                Educational health guidance — never a diagnosis
              </span>
              <h1 className="mt-6 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
                Clearer health information, <span className="text-primary">when you need it.</span>
              </h1>
              <p className="mx-auto mt-5 max-w-2xl text-lg text-muted-foreground leading-relaxed">
                MediGuide AI helps you understand health information and prepare for conversations
                with clinicians. Ask questions, explore symptoms, and turn confusion into calm.
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Link
                  to="/register"
                  className="inline-flex h-12 items-center gap-2 rounded-lg bg-gradient-primary px-6 text-base font-medium text-primary-foreground shadow-elegant transition-transform hover:scale-[1.02]"
                >
                  Get health information you can understand
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
                <a
                  href="#how-it-works"
                  className="inline-flex h-12 items-center gap-2 rounded-lg border bg-background/80 px-6 text-base font-medium text-foreground backdrop-blur transition-colors hover:bg-background"
                >
                  Explore how it works
                  <ChevronDown className="h-4 w-4" aria-hidden />
                </a>
              </div>

              <div className="mx-auto mt-10 max-w-xl">
                <Disclaimer variant="compact" />
              </div>
            </div>
          </div>
        </section>

        {/* FEATURES */}
        <section
          aria-labelledby="features-heading"
          className="mx-auto max-w-6xl px-4 py-20 sm:px-6"
        >
          <div className="mx-auto max-w-2xl text-center">
            <h2 id="features-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">
              Everything you need to feel informed
            </h2>
            <p className="mt-3 text-muted-foreground">
              Five friendly tools that turn medical jargon into clarity — always paired with clear
              safety guidance.
            </p>
          </div>

          <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <li
                key={f.title}
                className="group rounded-2xl border bg-card p-6 shadow-soft transition-all hover:-translate-y-0.5 hover:shadow-elegant"
              >
                <span
                  aria-hidden
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-teal text-secondary-foreground shadow-soft"
                >
                  <f.icon className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-lg font-semibold text-card-foreground">{f.title}</h3>
                <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                  {f.description}
                </p>
              </li>
            ))}
          </ul>
        </section>

        {/* HOW IT WORKS */}
        <section id="how-it-works" aria-labelledby="how-heading" className="bg-surface py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto max-w-2xl text-center">
              <h2 id="how-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">
                How it works
              </h2>
              <p className="mt-3 text-muted-foreground">
                Three simple steps. Designed for real people, not medical experts.
              </p>
            </div>

            <ol className="mt-12 grid gap-6 md:grid-cols-3">
              {STEPS.map((s) => (
                <li key={s.n} className="relative rounded-2xl border bg-card p-6 shadow-soft">
                  <span className="font-serif text-4xl text-secondary">{s.n}</span>
                  <h3 className="mt-3 text-lg font-semibold">{s.title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* PRIVACY & SAFETY */}
        <section aria-labelledby="privacy-heading" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Privacy &amp; safety
              </span>
              <h2
                id="privacy-heading"
                className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl"
              >
                Built with your privacy in mind
              </h2>
              <p className="mt-4 text-muted-foreground leading-relaxed">
                MediGuide AI is designed to be careful with your health information. You control
                what's saved, what's shared with the assistant and what's deleted. Emergency-risk
                language is detected and always shown with a clear escalation message.
              </p>
              <ul className="mt-6 space-y-3 text-sm">
                {[
                  "You choose what personal health data to store — nothing is required.",
                  "Sensitive profile details are only sent to the assistant with your explicit consent.",
                  "Emergency-signal detection with clear guidance to contact local emergency services.",
                  "Export or permanently delete your data at any time.",
                ].map((item) => (
                  <li key={item} className="flex gap-3">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-secondary" aria-hidden />
                    <span className="text-foreground">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="relative rounded-3xl border bg-gradient-hero p-8 shadow-elegant">
              <div className="rounded-2xl border bg-card p-5 shadow-soft">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Assistant preview
                </p>
                <p className="mt-2 text-sm text-foreground">
                  <span className="font-medium">You:</span> Persistent headache for 3 days, worse in
                  the morning.
                </p>
                <div className="mt-4 rounded-lg bg-surface p-4 text-sm">
                  <p className="font-semibold text-foreground">Plain-language summary</p>
                  <p className="mt-1 text-muted-foreground">
                    Many things — from dehydration to tension or eye strain — can cause a multi-day
                    headache.
                  </p>
                  <p className="mt-3 font-semibold text-foreground">
                    Possibilities to discuss
                    <span className="ml-1 rounded bg-warning/20 px-1.5 py-0.5 text-[10px] font-medium text-warning-foreground">
                      Not a diagnosis
                    </span>
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    Tension-type headaches, migraine, dehydration or sinus-related pain are common
                    general explanations.
                  </p>
                  <p className="mt-3 font-semibold text-destructive">When to seek care</p>
                  <p className="mt-1 text-muted-foreground">
                    Sudden, severe headache, confusion, vision changes or fever — seek urgent
                    medical care.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section aria-labelledby="faq-heading" className="bg-surface py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <div className="text-center">
              <h2 id="faq-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">
                Frequently asked questions
              </h2>
              <p className="mt-3 text-muted-foreground">Straight answers, plainly written.</p>
            </div>

            <div className="mt-10 divide-y rounded-2xl border bg-card shadow-soft">
              {FAQ.map((item) => (
                <details key={item.q} className="group p-5 open:bg-surface-muted">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-left">
                    <span className="text-base font-medium text-foreground">{item.q}</span>
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                      aria-hidden
                    />
                  </summary>
                  <p className="mt-3 text-sm text-muted-foreground leading-relaxed">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="mx-auto max-w-4xl px-4 py-20 sm:px-6">
          <div className="rounded-3xl border bg-gradient-primary p-10 text-center shadow-elegant sm:p-14">
            <h2 className="text-3xl font-semibold tracking-tight text-primary-foreground sm:text-4xl">
              Ready to feel more informed?
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-primary-foreground/85">
              Create a free account and start understanding your health with clarity — never
              certainty.
            </p>
            <Link
              to="/register"
              className="mt-8 inline-flex h-12 items-center gap-2 rounded-lg bg-background px-6 text-base font-medium text-foreground shadow-soft transition-transform hover:scale-[1.02]"
            >
              Get started — it's free
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
