import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  deleteMedicationLookup,
  listMedicationLookups,
  lookupMedication,
  type MedicationInfo,
} from "@/lib/medications.functions";
import { Disclaimer } from "@/components/Disclaimer";
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  History,
  Info,
  Loader2,
  Pill,
  Search,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/medications")({
  head: () => ({ meta: [{ title: "Medication Information — MediGuide AI" }] }),
  component: MedsPage,
});

function MedsPage() {
  const qc = useQueryClient();
  const lookupFn = useServerFn(lookupMedication);
  const listFn = useServerFn(listMedicationLookups);
  const deleteFn = useServerFn(deleteMedicationLookup);

  const [med, setMed] = useState("");
  const [question, setQuestion] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [activeInfo, setActiveInfo] = useState<MedicationInfo | null>(null);

  const { data: history } = useQuery({
    queryKey: ["medication_lookups"],
    queryFn: () => listFn(),
  });

  const mutation = useMutation({
    mutationFn: (payload: { medication: string; question?: string }) => lookupFn({ data: payload }),
    onSuccess: (res) => {
      setActiveInfo(res);
      if (res.found) {
        qc.invalidateQueries({ queryKey: ["medication_lookups"] });
      }
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Medication lookup failed");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteFn({ data: { id } }),
    onSuccess: () => {
      toast.success("Lookup removed");
      qc.invalidateQueries({ queryKey: ["medication_lookups"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Delete failed"),
  });

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = med.trim();
    if (!trimmed) {
      setValidationError("Please enter a medication name.");
      return;
    }
    setValidationError(null);
    mutation.mutate({
      medication: trimmed,
      question: question.trim() || undefined,
    });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Medication Information</h1>
        <p className="text-sm text-muted-foreground">
          Search official FDA drug label information for uses, side effects, precautions, and
          interactions. Always verify with your pharmacist or clinician.
        </p>
      </div>

      <form onSubmit={handleSearch} noValidate className="rounded-xl border bg-card p-5 space-y-4">
        {validationError && (
          <p role="alert" className="text-xs text-destructive">
            {validationError}
          </p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="med-name">
              Medication name *
            </label>
            <input
              id="med-name"
              value={med}
              onChange={(e) => {
                setMed(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder="e.g. Ibuprofen, Metformin, Lisinopril"
              className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="med-question">
              Specific question{" "}
              <span className="text-xs font-normal text-muted-foreground">(optional)</span>
            </label>
            <input
              id="med-question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. Common side effects or interactions"
              className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={mutation.isPending}
          className="inline-flex h-10 items-center gap-2 rounded-md bg-gradient-primary px-5 text-sm font-medium text-primary-foreground shadow-soft disabled:opacity-60"
        >
          {mutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Searching official labels…
            </>
          ) : (
            <>
              <Search className="h-4 w-4" /> Search medication
            </>
          )}
        </button>
      </form>

      {mutation.isError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
          <span>{(mutation.error as Error).message}</span>
        </div>
      )}

      {activeInfo && !activeInfo.found && (
        <div className="rounded-xl border bg-card p-6 space-y-4">
          <div className="flex items-start gap-3">
            <Info className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-semibold">
                No matching medication found for "{activeInfo.query}"
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                {activeInfo.noMatchReason ||
                  "MediGuide AI does not guess or fabricate medication information. Check the spelling or try the generic name."}
              </p>
            </div>
          </div>

          {activeInfo.suggestions.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                Did you mean:
              </p>
              <div className="flex flex-wrap gap-2">
                {activeInfo.suggestions.map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    onClick={() => {
                      setMed(sug);
                      mutation.mutate({ medication: sug });
                    }}
                    className="rounded-full border bg-surface px-3 py-1 text-xs font-medium hover:bg-muted"
                  >
                    {sug}
                  </button>
                ))}
              </div>
            </div>
          )}

          <p className="text-xs text-muted-foreground">{activeInfo.disclaimer}</p>
        </div>
      )}

      {activeInfo && activeInfo.found && (
        <div className="space-y-4">
          <div className="rounded-xl border bg-card p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Pill className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-xl font-semibold">
                    {activeInfo.genericNames[0] || activeInfo.brandNames[0] || activeInfo.query}
                  </h2>
                  {activeInfo.brandNames.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Brand names: {activeInfo.brandNames.join(", ")}
                    </p>
                  )}
                </div>
              </div>
              <span className="rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">
                {activeInfo.sourceLabel}
              </span>
            </div>

            {(activeInfo.drugClasses.length > 0 ||
              activeInfo.route.length > 0 ||
              (activeInfo.strength?.length ?? 0) > 0 ||
              (activeInfo.dosageForm?.length ?? 0) > 0) && (
              <p className="text-xs text-muted-foreground">
                {[
                  activeInfo.genericNames.length > 0
                    ? `Generic: ${activeInfo.genericNames.join(", ")}`
                    : null,
                  activeInfo.strength && activeInfo.strength.length > 0
                    ? `Strength: ${activeInfo.strength.join(", ")}`
                    : null,
                  activeInfo.dosageForm && activeInfo.dosageForm.length > 0
                    ? `Form: ${activeInfo.dosageForm.join(", ")}`
                    : null,
                  activeInfo.route.length > 0 ? `Route: ${activeInfo.route.join(", ")}` : null,
                  activeInfo.drugClasses.length > 0
                    ? `Class: ${activeInfo.drugClasses.join(" · ")}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>

          {activeInfo.plainLanguageSummary && (
            <InfoSection icon={BookOpen} title="Plain-language overview">
              {activeInfo.plainLanguageSummary}
            </InfoSection>
          )}

          {activeInfo.uses && (
            <InfoSection icon={Info} title="General uses (FDA Indications)">
              {activeInfo.uses}
            </InfoSection>
          )}

          {activeInfo.sideEffects && (
            <InfoSection icon={AlertTriangle} title="Reported side effects">
              {activeInfo.sideEffects}
            </InfoSection>
          )}

          {activeInfo.precautions && (
            <InfoSection icon={ShieldAlert} title="Warnings & precautions">
              {activeInfo.precautions}
            </InfoSection>
          )}

          {activeInfo.interactions && (
            <InfoSection icon={AlertCircle} title="Potential drug interactions">
              {activeInfo.interactions}
            </InfoSection>
          )}

          {activeInfo.clinicianQuestions.length > 0 && (
            <div className="rounded-xl border bg-card p-5 space-y-2">
              <h3 className="text-sm font-semibold">
                Questions to ask your pharmacist or clinician
              </h3>
              <ul className="list-disc pl-5 space-y-1 text-sm text-foreground/90">
                {activeInfo.clinicianQuestions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </div>
          )}

          <p className="rounded-md bg-muted p-3 text-xs italic text-muted-foreground">
            {activeInfo.disclaimer}
          </p>
        </div>
      )}

      {/* Lookup history */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-base font-semibold">Recent medication lookups</h2>
        </div>
        {!history || history.length === 0 ? (
          <p className="text-sm text-muted-foreground rounded-xl border bg-card p-4">
            Your searched medications will appear here for quick reference.
          </p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {history.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 p-3.5">
                <button
                  type="button"
                  onClick={() => {
                    if (item.info && typeof item.info === "object") {
                      setActiveInfo(item.info as unknown as MedicationInfo);
                      setMed(item.medication);
                    }
                  }}
                  className="text-left flex-1 hover:underline"
                >
                  <p className="text-sm font-medium">{item.medication}</p>
                  <p className="text-xs text-muted-foreground">
                    Searched {new Date(item.created_at).toLocaleString()}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => deleteMutation.mutate(item.id)}
                  aria-label={`Delete ${item.medication} lookup`}
                  className="text-muted-foreground hover:text-destructive p-1.5"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Disclaimer variant="compact" />
    </div>
  );
}

function InfoSection({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children: string;
}) {
  return (
    <div className="rounded-xl border bg-card p-5 space-y-2">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">{children}</p>
    </div>
  );
}
