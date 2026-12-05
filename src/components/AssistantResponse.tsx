import {
  AlertTriangle,
  Info,
  Stethoscope,
  HeartPulse,
  ClipboardList,
  MessageSquareQuote,
} from "lucide-react";
import type { StructuredResponse } from "@/lib/ai.functions";

type Structured = StructuredResponse;

const SEVERITY_STYLES: Record<string, string> = {
  routine: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  soon: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  urgent: "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200",
  emergency: "bg-red-600 text-white",
};

export function AssistantResponse({ data }: { data: Structured }) {
  const severity = data.severity ?? "routine";
  return (
    <div className="space-y-4">
      {severity === "emergency" && (
        <div className="rounded-lg border-2 border-red-600 bg-red-50 dark:bg-red-950/40 p-4 flex gap-3">
          <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-red-700 dark:text-red-300">Possible emergency</p>
            <p className="text-sm text-red-800 dark:text-red-200 mt-1">
              Call your local emergency number now (911 in the US, 112 in the EU, 999 in the UK).
            </p>
          </div>
        </div>
      )}
      <div className="flex items-center gap-2">
        <span
          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${SEVERITY_STYLES[severity] ?? SEVERITY_STYLES.routine}`}
        >
          {severity.toUpperCase()}
        </span>
      </div>
      {data.summary && (
        <Section icon={Info} title="Summary">
          {data.summary}
        </Section>
      )}
      {data.educational_info && (
        <Section icon={Stethoscope} title="Educational information">
          {data.educational_info}
        </Section>
      )}
      {data.possibilities && data.possibilities.length > 0 && (
        <ListSection
          icon={ClipboardList}
          title="General possibilities (not a diagnosis)"
          items={data.possibilities}
        />
      )}
      {data.self_care && data.self_care.length > 0 && (
        <ListSection icon={HeartPulse} title="Self-care" items={data.self_care} />
      )}
      {data.when_to_seek_care && data.when_to_seek_care.length > 0 && (
        <ListSection
          icon={AlertTriangle}
          title="When to seek care"
          items={data.when_to_seek_care}
        />
      )}
      {data.clinician_questions && data.clinician_questions.length > 0 && (
        <ListSection
          icon={MessageSquareQuote}
          title="Questions to ask your clinician"
          items={data.clinician_questions}
        />
      )}
      {data.disclaimer && (
        <p className="rounded-md bg-muted p-3 text-xs italic text-muted-foreground">
          {data.disclaimer}
        </p>
      )}
    </div>
  );
}

function Section({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-center gap-2 mb-2">
        <Icon className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">{children}</p>
    </div>
  );
}

function ListSection({
  icon: Icon,
  title,
  items,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  items: string[];
}) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-center gap-2 mb-2">
        <Icon className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      <ul className="list-disc pl-5 space-y-1 text-sm text-foreground/90">
        {items.map((it, i) => (
          <li key={i}>{it}</li>
        ))}
      </ul>
    </div>
  );
}
