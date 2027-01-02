import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { askAssistant, type AskResult } from "@/lib/ai.functions";
import { AssistantResponse } from "@/components/AssistantResponse";
import { Disclaimer } from "@/components/Disclaimer";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Loader2,
  PhoneCall,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/symptoms")({
  head: () => ({ meta: [{ title: "Symptom Guidance — MediGuide AI" }] }),
  component: SymptomsPage,
});

const COMMON_SYMPTOMS = [
  "Headache",
  "Fever / Chills",
  "Sore throat",
  "Cough",
  "Fatigue",
  "Nausea / Upset stomach",
  "Dizziness",
  "Body aches",
  "Rash / Skin irritation",
  "Joint pain",
  "Congestion",
  "Sleep disturbance",
];

const ASSOCIATED_SYMPTOMS = [
  "Loss of appetite",
  "Sweating",
  "Sensitivity to light or sound",
  "Mild shortness of breath on exertion",
  "Swollen lymph nodes",
  "Muscle weakness",
];

const RED_FLAG_CHECKS = [
  "Chest pain, pressure, or tightness",
  "Severe difficulty breathing or gasping for air",
  "Sudden weakness, numbness, facial drooping, or slurred speech",
  "Sudden, worst headache of your life",
  "Severe uncontrolled bleeding or coughing/vomiting blood",
  "Swelling of lips, tongue, or throat / severe allergic reaction",
  "Fainting, confusion, or loss of consciousness",
  "Thoughts of harming yourself or others",
];

function SymptomsPage() {
  const askFn = useServerFn(askAssistant);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [description, setDescription] = useState("");
  const [duration, setDuration] = useState("");
  const [severity, setSeverity] = useState<"mild" | "moderate" | "severe">("mild");
  const [associated, setAssociated] = useState<string[]>([]);
  const [redFlags, setRedFlags] = useState<string[]>([]);
  const [stepError, setStepError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => {
      const prompt = [
        "Please provide educational symptom guidance (NOT a diagnosis) for the following guided intake:",
        `Selected symptoms: ${selectedSymptoms.join(", ") || "None selected"}`,
        `Own words description: ${description || "None provided"}`,
        `Duration: ${duration || "Not specified"}`,
        `Severity: ${severity}`,
        `Associated symptoms: ${associated.join(", ") || "None"}`,
        `Emergency red flags reported: ${redFlags.join(", ") || "None"}`,
        "Include plain-language educational possibilities to discuss with a clinician, appropriate self-care steps, when to book an appointment, and emergency warning signs.",
      ].join("\n");

      return askFn({
        data: {
          message: prompt,
          topic: "symptom",
        },
      }) as Promise<AskResult>;
    },
    onSuccess: () => setStep(4),
  });

  function toggleItem(list: string[], setList: (v: string[]) => void, item: string) {
    setList(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  }

  function goToStep2() {
    if (selectedSymptoms.length === 0 && !description.trim()) {
      setStepError("Please select at least one symptom or describe what you are experiencing.");
      return;
    }
    setStepError(null);
    setStep(2);
  }

  function goToStep3() {
    if (!duration.trim()) {
      setStepError("Please indicate how long you have had these symptoms.");
      return;
    }
    setStepError(null);
    setStep(3);
  }

  function completeAssessment() {
    setStepError(null);
    if (redFlags.length > 0) {
      setStep(4);
      return;
    }
    mutation.mutate();
  }

  function resetWizard() {
    setStep(1);
    setSelectedSymptoms([]);
    setDescription("");
    setDuration("");
    setSeverity("mild");
    setAssociated([]);
    setRedFlags([]);
    setStepError(null);
    mutation.reset();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Guided Symptom Information</h1>
        <p className="text-sm text-muted-foreground">
          Step-by-step educational triage to help you decide next steps. Never a diagnosis.
        </p>
      </div>

      {/* Stepper */}
      <ol className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        {[
          { n: 1, label: "1. Symptoms" },
          { n: 2, label: "2. Timeline & Severity" },
          { n: 3, label: "3. Safety Check" },
          { n: 4, label: "4. Guidance" },
        ].map((item) => (
          <li
            key={item.n}
            className={
              "rounded-lg border px-3 py-2 text-center font-medium " +
              (step === item.n
                ? "border-primary bg-primary/10 text-primary"
                : step > item.n
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                  : "bg-card text-muted-foreground")
            }
          >
            {item.label}
          </li>
        ))}
      </ol>

      {stepError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{stepError}</span>
        </div>
      )}

      {/* STEP 1 */}
      {step === 1 && (
        <div className="rounded-xl border bg-card p-6 space-y-5">
          <div>
            <h2 className="font-semibold">Select any symptoms you are noticing</h2>
            <p className="text-xs text-muted-foreground mt-1">
              Choose one or more, or describe them below.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {COMMON_SYMPTOMS.map((sym) => {
                const active = selectedSymptoms.includes(sym);
                return (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => toggleItem(selectedSymptoms, setSelectedSymptoms, sym)}
                    className={
                      "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors " +
                      (active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "bg-background hover:bg-muted")
                    }
                  >
                    {sym}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="sym-desc">
              Describe your symptoms in your own words
            </label>
            <textarea
              id="sym-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              placeholder="e.g. Dull headache behind my eyes that gets worse in the afternoon, plus mild fatigue."
              className="w-full rounded-md border bg-background p-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={goToStep2}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-gradient-primary px-5 text-sm font-medium text-primary-foreground shadow-soft"
            >
              Continue <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2 */}
      {step === 2 && (
        <div className="rounded-xl border bg-card p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1.5" htmlFor="sym-duration">
                How long has this been happening? *
              </label>
              <input
                id="sym-duration"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                placeholder="e.g. 2 days, 3 weeks"
                className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1.5" htmlFor="sym-severity">
                Overall severity
              </label>
              <select
                id="sym-severity"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as "mild" | "moderate" | "severe")}
                className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="mild">Mild (noticeable, manageable)</option>
                <option value="moderate">Moderate (interfering with daily activities)</option>
                <option value="severe">Severe (intense or worsening quickly)</option>
              </select>
            </div>
          </div>

          <div>
            <p className="text-sm font-medium mb-2">Any associated symptoms? (optional)</p>
            <div className="flex flex-wrap gap-2">
              {ASSOCIATED_SYMPTOMS.map((item) => {
                const active = associated.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleItem(associated, setAssociated, item)}
                    className={
                      "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors " +
                      (active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "bg-background hover:bg-muted")
                    }
                  >
                    {item}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => {
                setStepError(null);
                setStep(1);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-md border px-4 text-sm font-medium hover:bg-muted"
            >
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            <button
              type="button"
              onClick={goToStep3}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-gradient-primary px-5 text-sm font-medium text-primary-foreground shadow-soft"
            >
              Continue <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3 */}
      {step === 3 && (
        <div className="rounded-xl border bg-card p-6 space-y-5">
          <div>
            <h2 className="font-semibold flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Emergency Warning Sign Check
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              Check any warning signs you are experiencing right now. If none apply, leave all
              unchecked and continue.
            </p>
          </div>

          <div className="space-y-2.5">
            {RED_FLAG_CHECKS.map((flag) => {
              const checked = redFlags.includes(flag);
              return (
                <label
                  key={flag}
                  className={
                    "flex items-start gap-3 rounded-lg border p-3 text-sm cursor-pointer transition-colors " +
                    (checked ? "border-destructive bg-destructive/10" : "hover:bg-muted/50")
                  }
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleItem(redFlags, setRedFlags, flag)}
                    className="mt-0.5 h-4 w-4 rounded border"
                  />
                  <span>{flag}</span>
                </label>
              );
            })}
          </div>

          {redFlags.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border-2 border-red-600 bg-red-50 dark:bg-red-950/40 p-4 space-y-2"
            >
              <p className="font-semibold text-red-700 dark:text-red-300 flex items-center gap-2">
                <PhoneCall className="h-4 w-4" /> Immediate emergency attention recommended
              </p>
              <p className="text-sm text-red-800 dark:text-red-200">
                Because you selected one or more urgent warning signs, do not wait for online
                guidance. Call your local emergency number (911 in the US, 112 in the EU, 999 in the
                UK) or go to the nearest emergency room right away.
              </p>
            </div>
          )}

          {mutation.isError && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {(mutation.error as Error).message}
            </div>
          )}

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => setStep(2)}
              disabled={mutation.isPending}
              className="inline-flex h-10 items-center gap-2 rounded-md border px-4 text-sm font-medium hover:bg-muted"
            >
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            <button
              type="button"
              onClick={completeAssessment}
              disabled={mutation.isPending}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-gradient-primary px-5 text-sm font-medium text-primary-foreground shadow-soft disabled:opacity-60"
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Preparing guidance…
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" /> View educational guidance
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* STEP 4 */}
      {step === 4 && (
        <div className="space-y-5">
          {redFlags.length > 0 ? (
            <div
              role="alert"
              className="rounded-xl border-2 border-red-600 bg-red-50 dark:bg-red-950/40 p-6 space-y-3"
            >
              <div className="flex items-center gap-2 text-red-700 dark:text-red-300 font-semibold text-lg">
                <PhoneCall className="h-5 w-5" /> Seek Emergency Care Immediately
              </div>
              <p className="text-sm text-red-900 dark:text-red-100">
                You reported the following emergency warning sign(s):{" "}
                <strong>{redFlags.join("; ")}</strong>.
              </p>
              <p className="text-sm text-red-800 dark:text-red-200">
                Call <strong>911</strong> (US), <strong>112</strong> (EU), <strong>999</strong>{" "}
                (UK), or your local emergency service immediately, or have someone take you to the
                nearest emergency department. If you are experiencing thoughts of self-harm in the
                US, you can also call or text <strong>988</strong> for the Suicide &amp; Crisis
                Lifeline.
              </p>
            </div>
          ) : (
            mutation.data && <AssistantResponse data={mutation.data.structured} />
          )}

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={resetWizard}
              className="inline-flex h-10 items-center gap-2 rounded-md border px-4 text-sm font-medium hover:bg-muted"
            >
              Start another symptom check
            </button>
            <Link
              to="/appointments"
              className="inline-flex h-10 items-center gap-2 rounded-md bg-gradient-primary px-4 text-sm font-medium text-primary-foreground shadow-soft"
            >
              <CalendarClock className="h-4 w-4" /> Prepare for an appointment
            </Link>
          </div>
        </div>
      )}

      <Disclaimer variant="compact" />
    </div>
  );
}
