import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { CheckCircle2, Mail, Send } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/contact")({
  head: () => ({
    meta: [
      { title: "Contact — MediGuide AI" },
      {
        name: "description",
        content:
          "Get in touch with the MediGuide AI team. For medical emergencies, call your local emergency number.",
      },
      { property: "og:title", content: "Contact — MediGuide AI" },
      {
        property: "og:description",
        content: "Contact the MediGuide AI team.",
      },
    ],
  }),
  component: ContactPage,
});

function ContactPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [topic, setTopic] = useState("general");
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !message.trim()) {
      toast.error("Please fill in your email and message.");
      return;
    }
    const subject = encodeURIComponent(
      `[MediGuide AI - ${topic}] Message from ${name.trim() || email.trim()}`,
    );
    const body = encodeURIComponent(
      `From: ${name.trim() || "User"} (${email.trim()})\n\n${message.trim()}`,
    );
    window.location.href = `mailto:support@mediguide-ai.org?subject=${subject}&body=${body}`;
    setSubmitted(true);
    toast.success("Opened your email client to send the message");
  }

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 space-y-8">
        <div>
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Contact us</h1>
          <p className="mt-4 text-lg text-muted-foreground leading-relaxed">
            For general questions, feedback, privacy inquiries, or accessibility reports, reach out
            any time.
          </p>
        </div>

        <div className="rounded-2xl border bg-card p-6 shadow-soft">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-teal text-secondary-foreground">
              <Mail className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <p className="text-sm text-muted-foreground">Support Email</p>
              <a
                href="mailto:support@mediguide-ai.org"
                className="text-base font-medium text-foreground hover:underline"
              >
                support@mediguide-ai.org
              </a>
            </div>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border bg-card p-6 shadow-soft space-y-4"
        >
          <h2 className="text-lg font-semibold">Send a message</h2>
          {submitted && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Your message has been prepared in your email app.</span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1.5" htmlFor="c-name">
                Name
              </label>
              <input
                id="c-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1.5" htmlFor="c-email">
                Email *
              </label>
              <input
                id="c-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="c-topic">
              Topic
            </label>
            <select
              id="c-topic"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="general">General feedback</option>
              <option value="accessibility">Accessibility report</option>
              <option value="privacy">Privacy &amp; data inquiry</option>
              <option value="bug">Technical issue</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="c-msg">
              Message *
            </label>
            <textarea
              id="c-msg"
              rows={4}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Do not include sensitive personal health details here."
              className="w-full rounded-md border bg-background p-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <button
            type="submit"
            className="inline-flex h-10 items-center gap-2 rounded-md bg-gradient-primary px-5 text-sm font-medium text-primary-foreground shadow-soft"
          >
            <Send className="h-4 w-4" /> Send message
          </button>
        </form>

        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-foreground"
        >
          <p className="font-semibold text-destructive">Medical emergency?</p>
          <p className="mt-1 text-muted-foreground">
            Do not use this form for medical emergencies. Call your local emergency number
            immediately.
          </p>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
