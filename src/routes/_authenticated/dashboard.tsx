import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listSessions } from "@/lib/ai.functions";
import { listLabResults } from "@/lib/labs.functions";
import { listAppointments } from "@/lib/appointments.functions";
import { listMedicationLookups } from "@/lib/medications.functions";
import { getProfile } from "@/lib/profile.functions";
import {
  MessageCircle,
  Stethoscope,
  Pill,
  FlaskConical,
  CalendarClock,
  Sparkles,
  Settings,
  ArrowRight,
} from "lucide-react";
import { Disclaimer } from "@/components/Disclaimer";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — MediGuide AI" }] }),
  component: DashboardPage,
});

const TILES = [
  {
    to: "/assistant" as const,
    title: "AI Health Assistant",
    desc: "Ask health questions and get structured educational answers.",
    icon: MessageCircle,
  },
  {
    to: "/symptoms" as const,
    title: "Symptom Guidance",
    desc: "Complete a step-by-step symptom check with safety triage.",
    icon: Stethoscope,
  },
  {
    to: "/medications" as const,
    title: "Medication Information",
    desc: "Look up official uses, side effects, and precautions.",
    icon: Pill,
  },
  {
    to: "/labs" as const,
    title: "Lab Result Explainer",
    desc: "Upload PDF or image lab reports for plain-language insights.",
    icon: FlaskConical,
  },
  {
    to: "/appointments" as const,
    title: "Appointment Prep",
    desc: "Build a clinician-ready visit summary and export as PDF.",
    icon: CalendarClock,
  },
  {
    to: "/settings" as const,
    title: "Profile & Privacy",
    desc: "Manage profile details, AI consent, data export, and deletion.",
    icon: Settings,
  },
];

function DashboardPage() {
  const getProfileFn = useServerFn(getProfile);
  const listSessionsFn = useServerFn(listSessions);
  const listLabsFn = useServerFn(listLabResults);
  const listApptsFn = useServerFn(listAppointments);
  const listMedsFn = useServerFn(listMedicationLookups);

  const { data: profileData } = useQuery({
    queryKey: ["profile"],
    queryFn: () => getProfileFn(),
  });

  const { data: sessions } = useQuery({
    queryKey: ["chat_sessions"],
    queryFn: () => listSessionsFn(),
  });

  const { data: labs } = useQuery({
    queryKey: ["lab_results"],
    queryFn: () => listLabsFn(),
  });

  const { data: appointments } = useQuery({
    queryKey: ["appointments"],
    queryFn: () => listApptsFn(),
  });

  const { data: meds } = useQuery({
    queryKey: ["medication_lookups"],
    queryFn: () => listMedsFn(),
  });

  const displayName = profileData?.profile?.display_name || profileData?.email?.split("@")[0] || "";

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">
            <Sparkles className="h-3.5 w-3.5" /> Educational health workspace
          </div>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">
            {displayName ? `Welcome, ${displayName}` : "Welcome to MediGuide AI"}
          </h1>
          <p className="mt-1.5 text-muted-foreground">
            Explore health topics, understand lab reports, and prepare for your next appointment.
          </p>
        </div>
        <Link
          to="/settings"
          className="inline-flex h-9 items-center gap-2 self-start rounded-md border bg-card px-3.5 text-sm font-medium hover:bg-muted"
        >
          <Settings className="h-4 w-4 text-muted-foreground" />
          Account &amp; Privacy
        </Link>
      </div>

      {/* Feature cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {TILES.map(({ to, title, desc, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="group rounded-xl border bg-card p-5 shadow-soft transition-all hover:shadow-elegant hover:-translate-y-0.5 flex flex-col justify-between"
          >
            <div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon className="h-5 w-5" />
              </div>
              <h2 className="mt-4 font-semibold text-base">{title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{desc}</p>
            </div>
            <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-primary group-hover:underline">
              Open <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </Link>
        ))}
      </div>

      {/* Real saved activity sections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent conversations */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Recent conversations</h2>
            <Link to="/assistant" className="text-xs font-medium text-primary hover:underline">
              Open assistant
            </Link>
          </div>
          {!sessions || sessions.length === 0 ? (
            <p className="text-sm text-muted-foreground rounded-xl border bg-card p-4">
              No conversations yet. Start one in the AI Health Assistant.
            </p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {sessions.slice(0, 5).map((s) => (
                <li key={s.id}>
                  <Link
                    to="/assistant"
                    search={{ session: s.id }}
                    className="flex items-center justify-between gap-3 p-3.5 hover:bg-muted/50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{s.title}</p>
                      <p className="text-xs text-muted-foreground capitalize">
                        {s.topic ?? "general"}
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {new Date(s.updated_at).toLocaleDateString()}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Appointment summaries */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Appointment summaries</h2>
            <Link to="/appointments" className="text-xs font-medium text-primary hover:underline">
              Manage visits
            </Link>
          </div>
          {!appointments || appointments.length === 0 ? (
            <p className="text-sm text-muted-foreground rounded-xl border bg-card p-4">
              No saved appointments yet. Create one in Appointment Prep.
            </p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {appointments.slice(0, 5).map((a) => (
                <li key={a.id}>
                  <Link
                    to="/appointments"
                    className="flex items-center justify-between gap-3 p-3.5 hover:bg-muted/50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{a.title}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {a.clinician ? `${a.clinician} · ` : ""}
                        {a.questions.length} question{a.questions.length === 1 ? "" : "s"}
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {a.scheduled_for
                        ? new Date(a.scheduled_for).toLocaleDateString()
                        : "Unscheduled"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Recent lab reports */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Recent lab reports</h2>
            <Link to="/labs" className="text-xs font-medium text-primary hover:underline">
              Upload report
            </Link>
          </div>
          {!labs || labs.length === 0 ? (
            <p className="text-sm text-muted-foreground rounded-xl border bg-card p-4">
              No lab reports uploaded yet.
            </p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {labs.slice(0, 5).map((l) => (
                <li key={l.id}>
                  <Link
                    to="/labs"
                    className="flex items-center justify-between gap-3 p-3.5 hover:bg-muted/50"
                  >
                    <p className="text-sm font-medium truncate">{l.label}</p>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {new Date(l.created_at).toLocaleDateString()}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Recent medication lookups */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Recent medication lookups</h2>
            <Link to="/medications" className="text-xs font-medium text-primary hover:underline">
              Search medications
            </Link>
          </div>
          {!meds || meds.length === 0 ? (
            <p className="text-sm text-muted-foreground rounded-xl border bg-card p-4">
              No medication lookups yet.
            </p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {meds.slice(0, 5).map((m) => (
                <li key={m.id}>
                  <Link
                    to="/medications"
                    className="flex items-center justify-between gap-3 p-3.5 hover:bg-muted/50"
                  >
                    <p className="text-sm font-medium truncate">{m.medication}</p>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {new Date(m.created_at).toLocaleDateString()}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <Disclaimer variant="compact" />
    </div>
  );
}
