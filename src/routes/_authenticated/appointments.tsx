import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  createAppointment,
  deleteAppointment,
  generateAppointmentPrep,
  listAppointments,
  updateAppointment,
  type AppointmentRecord,
} from "@/lib/appointments.functions";
import { exportAppointmentPdf } from "@/lib/pdf-export";
import { Disclaimer } from "@/components/Disclaimer";
import { Check, Download, Edit3, Loader2, Plus, Printer, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/appointments")({
  head: () => ({ meta: [{ title: "Appointment Preparation — MediGuide AI" }] }),
  component: AppointmentsPage,
});

function AppointmentsPage() {
  const qc = useQueryClient();
  const listFn = useServerFn(listAppointments);
  const createFn = useServerFn(createAppointment);
  const updateFn = useServerFn(updateAppointment);
  const deleteFn = useServerFn(deleteAppointment);
  const generateFn = useServerFn(generateAppointmentPrep);

  const [title, setTitle] = useState("");
  const [clinician, setClinician] = useState("");
  const [scheduledFor, setScheduledFor] = useState("");
  const [reason, setReason] = useState("");
  const [concerns, setConcerns] = useState("");
  const [symptoms, setSymptoms] = useState("");
  const [medicalHistory, setMedicalHistory] = useState("");
  const [medicationNotes, setMedicationNotes] = useState("");
  const [labNotes, setLabNotes] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSummary, setEditSummary] = useState("");
  const [editQuestionsText, setEditQuestionsText] = useState("");
  const [editConcerns, setEditConcerns] = useState("");
  const [editSymptoms, setEditSymptoms] = useState("");
  const [editHistory, setEditHistory] = useState("");
  const [editMeds, setEditMeds] = useState("");
  const [editLabs, setEditLabs] = useState("");

  const { data: appointments, isLoading } = useQuery({
    queryKey: ["appointments"],
    queryFn: () => listFn(),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createFn({
        data: {
          title: title.trim(),
          clinician: clinician.trim(),
          scheduledFor,
          reason: reason.trim(),
          details: {
            concerns: concerns.trim(),
            symptoms: symptoms.trim(),
            medicalHistory: medicalHistory.trim(),
            medicationNotes: medicationNotes.trim(),
            labNotes: labNotes.trim(),
            summary: "",
          },
        },
      }),
    onSuccess: () => {
      toast.success("Appointment created");
      setTitle("");
      setClinician("");
      setScheduledFor("");
      setReason("");
      setConcerns("");
      setSymptoms("");
      setMedicalHistory("");
      setMedicationNotes("");
      setLabNotes("");
      qc.invalidateQueries({ queryKey: ["appointments"] });
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : "Failed to save appointment"),
  });

  const generateMutation = useMutation({
    mutationFn: (id: string) => generateFn({ data: { id } }),
    onSuccess: () => {
      toast.success("Structured summary and questions generated");
      qc.invalidateQueries({ queryKey: ["appointments"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Generation failed"),
  });

  const updateMutation = useMutation({
    mutationFn: (a: AppointmentRecord) =>
      updateFn({
        data: {
          id: a.id,
          questions: editQuestionsText
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean),
          details: {
            concerns: editConcerns.trim(),
            symptoms: editSymptoms.trim(),
            medicalHistory: editHistory.trim(),
            medicationNotes: editMeds.trim(),
            labNotes: editLabs.trim(),
            summary: editSummary.trim(),
          },
        },
      }),
    onSuccess: () => {
      toast.success("Appointment summary updated");
      setEditingId(null);
      qc.invalidateQueries({ queryKey: ["appointments"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to update"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteFn({ data: { id } }),
    onSuccess: () => {
      toast.success("Appointment deleted");
      qc.invalidateQueries({ queryKey: ["appointments"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Delete failed"),
  });

  function startEditing(a: AppointmentRecord) {
    setEditingId(a.id);
    setEditSummary(a.details.summary ?? "");
    setEditQuestionsText((a.questions ?? []).join("\n"));
    setEditConcerns(a.details.concerns ?? "");
    setEditSymptoms(a.details.symptoms ?? "");
    setEditHistory(a.details.medicalHistory ?? "");
    setEditMeds(a.details.medicationNotes ?? "");
    setEditLabs(a.details.labNotes ?? "");
  }

  async function handlePdfDownload(a: AppointmentRecord) {
    try {
      await exportAppointmentPdf(a);
      toast.success("PDF summary downloaded");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not generate PDF");
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="print:hidden">
        <h1 className="text-2xl font-semibold tracking-tight">Appointment Preparation</h1>
        <p className="text-sm text-muted-foreground">
          Organize your concerns, symptoms, medications, and lab notes into an editable summary and
          printable clinician checklist.
        </p>
      </div>

      {/* Creation Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) {
            toast.error("Appointment title is required");
            return;
          }
          createMutation.mutate();
        }}
        className="rounded-xl border bg-card p-6 space-y-4 print:hidden"
      >
        <h2 className="font-semibold">Prepare a new visit</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="appt-title">
              Visit title *
            </label>
            <input
              id="appt-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              placeholder="e.g. Annual Physical / Cardiology Follow-up"
              className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="appt-clinician">
              Clinician name
            </label>
            <input
              id="appt-clinician"
              value={clinician}
              onChange={(e) => setClinician(e.target.value)}
              placeholder="e.g. Dr. Patel"
              className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="appt-when">
              Appointment date &amp; time
            </label>
            <input
              id="appt-when"
              type="datetime-local"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="appt-reason">
              Primary reason for visit
            </label>
            <input
              id="appt-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Review blood pressure & fatigue"
              className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="appt-concerns">
              Main health concerns
            </label>
            <textarea
              id="appt-concerns"
              rows={2}
              value={concerns}
              onChange={(e) => setConcerns(e.target.value)}
              placeholder="What matters most to discuss during this visit?"
              className="w-full rounded-md border bg-background p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="appt-symptoms">
              Symptom timeline &amp; severity
            </label>
            <textarea
              id="appt-symptoms"
              rows={2}
              value={symptoms}
              onChange={(e) => setSymptoms(e.target.value)}
              placeholder="When did symptoms start? What helps or worsens them?"
              className="w-full rounded-md border bg-background p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="appt-history">
              Relevant medical history (optional)
            </label>
            <textarea
              id="appt-history"
              rows={2}
              value={medicalHistory}
              onChange={(e) => setMedicalHistory(e.target.value)}
              placeholder="Conditions, allergies, recent procedures..."
              className="w-full rounded-md border bg-background p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="appt-meds">
              Current medication &amp; supplement notes
            </label>
            <textarea
              id="appt-meds"
              rows={2}
              value={medicationNotes}
              onChange={(e) => setMedicationNotes(e.target.value)}
              placeholder="Medications you take or side effects noticed..."
              className="w-full rounded-md border bg-background p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium mb-1.5" htmlFor="appt-labs">
            Laboratory report notes (optional)
          </label>
          <textarea
            id="appt-labs"
            rows={2}
            value={labNotes}
            onChange={(e) => setLabNotes(e.target.value)}
            placeholder="Any recent lab values or tests you want to ask about..."
            className="w-full rounded-md border bg-background p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        <button
          type="submit"
          disabled={createMutation.isPending || !title.trim()}
          className="inline-flex h-10 items-center gap-2 rounded-md bg-gradient-primary px-5 text-sm font-medium text-primary-foreground shadow-soft disabled:opacity-60"
        >
          {createMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          Save appointment
        </button>
      </form>

      {/* Appointment cards */}
      <div className="space-y-4">
        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading appointments…
          </div>
        ) : !appointments || appointments.length === 0 ? (
          <p className="text-sm text-muted-foreground rounded-xl border bg-card p-5">
            No appointments saved yet. Add one above to generate a structured summary and questions.
          </p>
        ) : (
          appointments.map((a) => {
            const isEditing = editingId === a.id;
            return (
              <article key={a.id} className="rounded-xl border bg-card p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold">{a.title}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {a.clinician ?? "Clinician not specified"} ·{" "}
                      {a.scheduled_for
                        ? new Date(a.scheduled_for).toLocaleString()
                        : "Date not set"}
                    </p>
                    {a.reason && <p className="text-sm mt-2 font-medium">{a.reason}</p>}
                  </div>

                  <div className="flex items-center gap-1 print:hidden">
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingId(null) : startEditing(a))}
                      aria-label="Edit summary"
                      className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      {isEditing ? <X className="h-4 w-4" /> : <Edit3 className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(a.id)}
                      aria-label={`Delete appointment ${a.title}`}
                      className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-3 border-t pt-4">
                    <div>
                      <label className="block text-xs font-semibold mb-1">Editable Summary</label>
                      <textarea
                        rows={4}
                        value={editSummary}
                        onChange={(e) => setEditSummary(e.target.value)}
                        className="w-full rounded-md border bg-background p-2.5 text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold mb-1">Concerns</label>
                        <textarea
                          rows={2}
                          value={editConcerns}
                          onChange={(e) => setEditConcerns(e.target.value)}
                          className="w-full rounded-md border bg-background p-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1">Symptoms</label>
                        <textarea
                          rows={2}
                          value={editSymptoms}
                          onChange={(e) => setEditSymptoms(e.target.value)}
                          className="w-full rounded-md border bg-background p-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1">Medical History</label>
                        <textarea
                          rows={2}
                          value={editHistory}
                          onChange={(e) => setEditHistory(e.target.value)}
                          className="w-full rounded-md border bg-background p-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1">Medications</label>
                        <textarea
                          rows={2}
                          value={editMeds}
                          onChange={(e) => setEditMeds(e.target.value)}
                          className="w-full rounded-md border bg-background p-2 text-xs"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Lab Notes</label>
                      <textarea
                        rows={2}
                        value={editLabs}
                        onChange={(e) => setEditLabs(e.target.value)}
                        className="w-full rounded-md border bg-background p-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">
                        Questions to Ask (one per line)
                      </label>
                      <textarea
                        rows={5}
                        value={editQuestionsText}
                        onChange={(e) => setEditQuestionsText(e.target.value)}
                        className="w-full rounded-md border bg-background p-2.5 text-sm"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={updateMutation.isPending}
                        onClick={() => updateMutation.mutate(a)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-xs font-medium text-primary-foreground"
                      >
                        {updateMutation.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        Save edits
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="inline-flex h-9 items-center rounded-md border px-3 text-xs font-medium hover:bg-muted"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {a.details.summary && (
                      <div className="rounded-lg bg-surface p-4 text-sm space-y-1">
                        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Structured Visit Summary
                        </p>
                        <p className="whitespace-pre-wrap leading-relaxed">{a.details.summary}</p>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {a.details.concerns && (
                        <div className="rounded-lg border p-3">
                          <p className="font-semibold text-foreground">Health Concerns</p>
                          <p className="mt-1 text-muted-foreground whitespace-pre-wrap">
                            {a.details.concerns}
                          </p>
                        </div>
                      )}
                      {a.details.symptoms && (
                        <div className="rounded-lg border p-3">
                          <p className="font-semibold text-foreground">Symptoms &amp; Timeline</p>
                          <p className="mt-1 text-muted-foreground whitespace-pre-wrap">
                            {a.details.symptoms}
                          </p>
                        </div>
                      )}
                      {a.details.medicalHistory && (
                        <div className="rounded-lg border p-3">
                          <p className="font-semibold text-foreground">Relevant Medical History</p>
                          <p className="mt-1 text-muted-foreground whitespace-pre-wrap">
                            {a.details.medicalHistory}
                          </p>
                        </div>
                      )}
                      {a.details.medicationNotes && (
                        <div className="rounded-lg border p-3">
                          <p className="font-semibold text-foreground">Medication Notes</p>
                          <p className="mt-1 text-muted-foreground whitespace-pre-wrap">
                            {a.details.medicationNotes}
                          </p>
                        </div>
                      )}
                      {a.details.labNotes && (
                        <div className="rounded-lg border p-3 sm:col-span-2">
                          <p className="font-semibold text-foreground">Lab Report Notes</p>
                          <p className="mt-1 text-muted-foreground whitespace-pre-wrap">
                            {a.details.labNotes}
                          </p>
                        </div>
                      )}
                    </div>

                    {a.questions && a.questions.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Questions to Ask My Clinician
                        </p>
                        <ol className="list-decimal pl-5 space-y-1 text-sm">
                          {a.questions.map((q, i) => (
                            <li key={i}>{q}</li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </>
                )}

                <div className="flex flex-wrap gap-2 pt-2 border-t print:hidden">
                  <button
                    type="button"
                    onClick={() => generateMutation.mutate(a.id)}
                    disabled={generateMutation.isPending}
                    className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-60"
                  >
                    {generateMutation.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-primary" />
                    )}
                    {a.details.summary
                      ? "Regenerate summary & questions"
                      : "Generate summary & questions"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePdfDownload(a)}
                    className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-muted"
                  >
                    <Download className="h-3.5 w-3.5" /> Download PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-muted"
                  >
                    <Printer className="h-3.5 w-3.5" /> Print
                  </button>
                </div>
              </article>
            );
          })
        )}
      </div>

      <Disclaimer variant="compact" className="print:hidden" />
    </div>
  );
}
