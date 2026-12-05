import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  analyzeLabReport,
  deleteLabResult,
  listLabResults,
  type LabReportAnalysis,
} from "@/lib/labs.functions";
import { extractTextFromLabFile, validateLabFile, type ExtractedLabItem } from "@/lib/lab-parser";
import { Disclaimer } from "@/components/Disclaimer";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FileText,
  FlaskConical,
  HelpCircle,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/labs")({
  head: () => ({ meta: [{ title: "Lab Result Explainer — MediGuide AI" }] }),
  component: LabsPage,
});

export function LabsPage() {
  const qc = useQueryClient();
  const analyzeFn = useServerFn(analyzeLabReport);
  const listFn = useServerFn(listLabResults);
  const deleteFn = useServerFn(deleteLabResult);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [label, setLabel] = useState("");
  const [rawText, setRawText] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState<string | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [fileMeta, setFileMeta] = useState<{
    method: "pasted" | "pdf-text" | "pdf-ocr" | "image-ocr";
    fileName: string | null;
    fileSize: number | null;
    mimeType: "application/pdf" | "image/jpeg" | "image/jpg" | "image/png" | null;
  }>({
    method: "pasted",
    fileName: null,
    fileSize: null,
    mimeType: null,
  });

  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);

  const { data: reports, isLoading: loadingReports } = useQuery({
    queryKey: ["lab_results"],
    queryFn: () => listFn(),
  });

  const analyzeMutation = useMutation({
    mutationFn: () =>
      analyzeFn({
        data: {
          label:
            label.trim() || fileMeta.fileName || `Lab Report (${new Date().toLocaleDateString()})`,
          rawText: rawText.trim(),
          extractionMethod: fileMeta.method,
          fileName: fileMeta.fileName,
          fileSize: fileMeta.fileSize,
          mimeType: fileMeta.mimeType,
        },
      }),
    onSuccess: (saved) => {
      toast.success("Lab report processed and saved");
      setSelectedReportId(saved.id);
      setLabel("");
      setRawText("");
      setFileMeta({ method: "pasted", fileName: null, fileSize: null, mimeType: null });
      if (fileInputRef.current) fileInputRef.current.value = "";
      qc.invalidateQueries({ queryKey: ["lab_results"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not analyze lab report");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteFn({ data: { id } }),
    onSuccess: (_res, id) => {
      if (selectedReportId === id) setSelectedReportId(null);
      toast.success("Lab report deleted");
      qc.invalidateQueries({ queryKey: ["lab_results"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Delete failed"),
  });

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setExtractError(null);
    const check = validateLabFile(file);
    if (!check.ok) {
      setExtractError(check.error);
      toast.error(check.error);
      e.target.value = "";
      return;
    }

    setExtracting(true);
    setExtractProgress("Starting file processing…");
    try {
      const { text, method } = await extractTextFromLabFile(file, setExtractProgress);
      if (!text || text.trim().length < 10) {
        setExtractError(
          "No readable text could be extracted from this file. Please try a clearer image/PDF or paste the values manually.",
        );
        toast.error("Report text could not be extracted");
        return;
      }

      setRawText(text);
      if (!label.trim()) {
        setLabel(file.name.replace(/\.[^.]+$/, ""));
      }
      const normalizedMime = (file.type.toLowerCase() ||
        (check.kind === "pdf" ? "application/pdf" : "image/png")) as
        "application/pdf" | "image/jpeg" | "image/jpg" | "image/png";

      setFileMeta({
        method,
        fileName: file.name,
        fileSize: file.size,
        mimeType: normalizedMime,
      });
      toast.success("Text extracted from report — review and click Explain results");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to read uploaded file.";
      setExtractError(msg);
      toast.error(msg);
    } finally {
      setExtracting(false);
      setExtractProgress(null);
    }
  }

  const activeReport = reports?.find((r) => r.id === selectedReportId) ?? reports?.[0] ?? null;
  const activeAnalysis = activeReport?.explanation as LabReportAnalysis | null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Lab Result Explainer</h1>
        <p className="text-sm text-muted-foreground">
          Upload a PDF, JPG, JPEG, or PNG lab report (up to 10 MB) or paste lab text. Values, units,
          and reference ranges are extracted only when present and never invented.
        </p>
      </div>

      {/* Upload & text review form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (rawText.trim().length < 10) {
            setExtractError(
              "Please upload a readable lab report or paste at least 10 characters of lab values.",
            );
            return;
          }
          setExtractError(null);
          analyzeMutation.mutate();
        }}
        className="rounded-xl border bg-card p-6 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="lab-label">
              Report title
            </label>
            <input
              id="lab-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Annual Blood Panel — March"
              className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="lab-file">
              Upload report (PDF, JPG, JPEG, PNG — max 10 MB)
            </label>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                id="lab-file"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                onChange={handleFileSelect}
                disabled={extracting || analyzeMutation.isPending}
                className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-2 file:text-xs file:font-medium hover:file:bg-muted"
              />
            </div>
          </div>
        </div>

        {extracting && (
          <div className="flex items-center gap-2 rounded-lg border bg-surface p-3 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <span>{extractProgress ?? "Processing report…"}</span>
          </div>
        )}

        {extractError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{extractError}</span>
          </div>
        )}

        {fileMeta.fileName && !extracting && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
            <FileText className="h-4 w-4 shrink-0" />
            <span>
              Extracted from <strong>{fileMeta.fileName}</strong> ({fileMeta.method})
            </span>
          </div>
        )}

        <div>
          <label className="block text-sm font-medium mb-1.5" htmlFor="lab-text">
            Extracted or pasted lab text
          </label>
          <textarea
            id="lab-text"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            rows={6}
            placeholder="Upload a PDF/image above or paste values like:&#10;Hemoglobin: 13.2 g/dL (12.0 - 15.5)&#10;WBC: 6.5 K/uL (4.5 - 11.0)&#10;Total Cholesterol: 210 mg/dL (<200)"
            className="w-full rounded-md border bg-background p-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        <button
          type="submit"
          disabled={extracting || analyzeMutation.isPending || rawText.trim().length < 10}
          className="inline-flex h-10 items-center gap-2 rounded-md bg-gradient-primary px-5 text-sm font-medium text-primary-foreground shadow-soft disabled:opacity-60"
        >
          {analyzeMutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Analyzing &amp; saving…
            </>
          ) : (
            <>
              <Upload className="h-4 w-4" /> Explain &amp; save report
            </>
          )}
        </button>
      </form>

      {/* Saved reports & detail view */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Saved list */}
        <section className="lg:col-span-1 space-y-3">
          <h2 className="text-base font-semibold">Saved reports</h2>
          {loadingReports ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading reports…
            </div>
          ) : !reports || reports.length === 0 ? (
            <p className="text-sm text-muted-foreground rounded-xl border bg-card p-4">
              No saved lab reports yet.
            </p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {reports.map((r) => {
                const isActive = activeReport?.id === r.id;
                return (
                  <li
                    key={r.id}
                    className={
                      "flex items-center justify-between gap-2 p-3 " +
                      (isActive ? "bg-primary/5" : "")
                    }
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedReportId(r.id)}
                      className="text-left flex-1 min-w-0"
                    >
                      <p
                        className={
                          "text-sm truncate " +
                          (isActive ? "font-semibold text-primary" : "font-medium")
                        }
                      >
                        {r.label}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(r.created_at).toLocaleDateString()}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(r.id)}
                      aria-label={`Delete report ${r.label}`}
                      className="text-muted-foreground hover:text-destructive p-1.5"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Report viewer */}
        <section className="lg:col-span-2 space-y-4">
          {!activeReport || !activeAnalysis ? (
            <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
              <FlaskConical className="mx-auto h-8 w-8 text-muted-foreground/60 mb-2" />
              Select a saved report or upload a new one to view plain-language explanations.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border bg-card p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold">{activeReport.label}</h2>
                  <span className="text-xs text-muted-foreground">
                    {new Date(activeReport.created_at).toLocaleString()}
                  </span>
                </div>
                <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
                  {activeAnalysis.summary}
                </p>
                {activeAnalysis.unreadableWarning && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{activeAnalysis.unreadableWarning}</span>
                  </div>
                )}
              </div>

              {activeAnalysis.items && activeAnalysis.items.length > 0 && (
                <div className="rounded-xl border bg-card overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="text-left p-3">Test</th>
                        <th className="text-left p-3">Value</th>
                        <th className="text-left p-3">Reference Range</th>
                        <th className="text-left p-3">Range Check</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {activeAnalysis.items.map((item, idx) => (
                        <tr key={`${item.testName}-${idx}`} className="align-top">
                          <td className="p-3">
                            <p className="font-medium">{item.testName}</p>
                            <p className="text-xs text-muted-foreground mt-1">{item.explanation}</p>
                          </td>
                          <td className="p-3 whitespace-nowrap font-mono text-xs">
                            {item.value} {item.unit ?? "(unit not stated)"}
                          </td>
                          <td className="p-3 whitespace-nowrap text-xs text-muted-foreground">
                            {item.referenceRange ?? "Not provided"}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            <StatusBadge status={item.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {activeAnalysis.clinicianQuestions &&
                activeAnalysis.clinicianQuestions.length > 0 && (
                  <div className="rounded-xl border bg-card p-5 space-y-2">
                    <h3 className="text-sm font-semibold">Questions for your clinician</h3>
                    <ul className="list-disc pl-5 space-y-1 text-sm text-foreground/90">
                      {activeAnalysis.clinicianQuestions.map((q, i) => (
                        <li key={i}>{q}</li>
                      ))}
                    </ul>
                  </div>
                )}

              <details className="rounded-xl border bg-card p-4">
                <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                  View extracted source text
                </summary>
                <pre className="mt-3 max-h-60 overflow-auto whitespace-pre-wrap text-xs font-mono text-muted-foreground">
                  {activeReport.raw_input}
                </pre>
              </details>
            </div>
          )}
        </section>
      </div>

      <Disclaimer variant="compact" />
    </div>
  );
}

function StatusBadge({ status }: { status: ExtractedLabItem["status"] }) {
  if (status === "high") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200 px-2.5 py-0.5 text-xs font-medium">
        <ArrowUp className="h-3 w-3" /> Above range
      </span>
    );
  }
  if (status === "low") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200 px-2.5 py-0.5 text-xs font-medium">
        <ArrowDown className="h-3 w-3" /> Below range
      </span>
    );
  }
  if (status === "normal") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200 px-2.5 py-0.5 text-xs font-medium">
        <CheckCircle2 className="h-3 w-3" /> Within range
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-muted text-muted-foreground px-2.5 py-0.5 text-xs font-medium">
      <HelpCircle className="h-3 w-3" /> Range unverified
    </span>
  );
}
