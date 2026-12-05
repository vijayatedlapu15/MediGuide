import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  askAssistant,
  deleteSession,
  getAssistantStatus,
  getSessionMessages,
  listSessions,
  type AskResult,
  type StructuredResponse,
} from "@/lib/ai.functions";
import { getProfile } from "@/lib/profile.functions";
import { AssistantResponse } from "@/components/AssistantResponse";
import { Disclaimer } from "@/components/Disclaimer";
import { AlertCircle, Loader2, MessageSquarePlus, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";

const searchSchema = z.object({ session: z.string().uuid().optional() });

const STARTER_PROMPTS = [
  "What do systolic and diastolic blood pressure numbers mean?",
  "What questions should I ask my doctor about persistent fatigue?",
  "How is a bacterial infection different from a viral infection?",
  "What does fasting before a blood test actually mean?",
];

export const Route = createFileRoute("/_authenticated/assistant")({
  head: () => ({ meta: [{ title: "AI Health Assistant — MediGuide AI" }] }),
  validateSearch: (s) => searchSchema.parse(s),
  component: AssistantPage,
});

function AssistantPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const qc = useQueryClient();

  const statusFn = useServerFn(getAssistantStatus);
  const askFn = useServerFn(askAssistant);
  const getMsgsFn = useServerFn(getSessionMessages);
  const listSessionsFn = useServerFn(listSessions);
  const deleteSessionFn = useServerFn(deleteSession);
  const getProfileFn = useServerFn(getProfile);

  const [input, setInput] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [includeProfileContext, setIncludeProfileContext] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const { data: aiStatus } = useQuery({
    queryKey: ["ai_status"],
    queryFn: () => statusFn(),
  });

  const { data: profileData } = useQuery({
    queryKey: ["profile"],
    queryFn: () => getProfileFn(),
  });

  const hasConsent = !!profileData?.profile?.consent_accepted_at;

  const { data: sessions } = useQuery({
    queryKey: ["chat_sessions"],
    queryFn: () => listSessionsFn(),
  });

  const { data: messages, isLoading: loadingMsgs } = useQuery({
    queryKey: ["chat_messages", search.session],
    queryFn: () =>
      search.session ? getMsgsFn({ data: { sessionId: search.session } }) : Promise.resolve([]),
    enabled: !!search.session,
  });

  const mutation = useMutation({
    mutationFn: (message: string) =>
      askFn({
        data: {
          sessionId: search.session,
          message,
          topic: "general",
          includeProfileContext: hasConsent && includeProfileContext,
        },
      }) as Promise<AskResult>,
    onSuccess: (res) => {
      if (!search.session) {
        navigate({ to: "/assistant", search: { session: res.sessionId }, replace: true });
      }
      qc.invalidateQueries({ queryKey: ["chat_messages", res.sessionId] });
      qc.invalidateQueries({ queryKey: ["chat_sessions"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not reach AI assistant");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (sessionId: string) => deleteSessionFn({ data: { sessionId } }),
    onSuccess: (_res, deletedId) => {
      if (search.session === deletedId) {
        navigate({ to: "/assistant", search: {}, replace: true });
      }
      qc.invalidateQueries({ queryKey: ["chat_sessions"] });
      toast.success("Conversation deleted");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Delete failed"),
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, mutation.isPending]);

  function startNewConversation() {
    setValidationError(null);
    mutation.reset();
    navigate({ to: "/assistant", search: {} });
  }

  function submitMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed) {
      setValidationError("Please enter a health question before sending.");
      return;
    }
    if (mutation.isPending) return;
    setValidationError(null);
    mutation.mutate(trimmed);
    setInput("");
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    submitMessage(input);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">AI Health Assistant</h1>
          <p className="text-sm text-muted-foreground">
            Ask questions in plain language. Educational guidance only — never a diagnosis.
          </p>
        </div>
        <button
          type="button"
          onClick={startNewConversation}
          className="inline-flex h-9 items-center gap-2 self-start rounded-md border bg-card px-3.5 text-sm font-medium hover:bg-muted"
        >
          <MessageSquarePlus className="h-4 w-4 text-primary" /> New conversation
        </button>
      </div>

      {aiStatus && !aiStatus.configured && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200"
        >
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden />
          <div>
            <p className="font-semibold">AI API key configuration required</p>
            <p className="mt-1">
              Set <code className="font-mono">GEMINI_API_KEY</code> or{" "}
              <code className="font-mono">OPENAI_API_KEY</code> in your{" "}
              <code className="font-mono">.env</code> file (or Vercel environment variables) to
              enable live AI responses. Emergency red-flag screening remains active.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
        {/* Conversation history sidebar */}
        <aside className="lg:col-span-1 rounded-xl border bg-card p-3 space-y-2 h-fit max-h-[65vh] overflow-y-auto">
          <p className="px-2 py-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Conversation History
          </p>
          {!sessions || sessions.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">No saved conversations yet.</p>
          ) : (
            <ul className="space-y-1">
              {sessions.map((s) => {
                const active = search.session === s.id;
                return (
                  <li
                    key={s.id}
                    className={
                      "group flex items-center justify-between gap-1 rounded-md px-2.5 py-2 text-xs transition-colors " +
                      (active ? "bg-primary/10 text-primary font-medium" : "hover:bg-muted")
                    }
                  >
                    <button
                      type="button"
                      onClick={() => navigate({ to: "/assistant", search: { session: s.id } })}
                      className="flex-1 text-left truncate"
                    >
                      {s.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(s.id)}
                      aria-label={`Delete conversation ${s.title}`}
                      className="opacity-70 hover:opacity-100 text-muted-foreground hover:text-destructive p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Chat stream & input */}
        <div className="lg:col-span-3 flex flex-col gap-4">
          <div className="rounded-xl border bg-card p-4 sm:p-5 min-h-[420px] max-h-[62vh] overflow-y-auto space-y-6">
            {loadingMsgs && search.session ? (
              <div className="flex items-center justify-center py-16 text-sm text-muted-foreground gap-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading conversation…
              </div>
            ) : (!messages || messages.length === 0) && !mutation.isPending ? (
              <div className="py-10 text-center space-y-5">
                <p className="text-sm text-muted-foreground max-w-md mx-auto">
                  Ask anything about medical terms, general health questions, or preparing for a
                  doctor visit.
                </p>
                <div className="flex flex-wrap justify-center gap-2 max-w-xl mx-auto">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => setInput(prompt)}
                      className="rounded-full border bg-surface px-3 py-1.5 text-xs text-foreground hover:bg-muted transition-colors text-left"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages?.map((m) => (
                <div key={m.id} className="space-y-2">
                  {m.role === "user" ? (
                    <div className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-primary text-primary-foreground px-4 py-2.5 text-sm whitespace-pre-wrap">
                        {m.content}
                      </div>
                    </div>
                  ) : (
                    <AssistantResponse data={(m.structured as StructuredResponse | null) ?? {}} />
                  )}
                </div>
              ))
            )}

            {mutation.isPending && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Generating educational response…
              </div>
            )}

            {mutation.isError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
                <span>{(mutation.error as Error).message}</span>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {hasConsent && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={includeProfileContext}
                onChange={(e) => setIncludeProfileContext(e.target.checked)}
                className="h-3.5 w-3.5 rounded border"
              />
              Include my consented profile context (age/sex) in this request
            </label>
          )}

          <form onSubmit={handleFormSubmit} noValidate className="space-y-2">
            {validationError && (
              <p role="alert" className="text-xs text-destructive">
                {validationError}
              </p>
            )}
            <div className="flex gap-2">
              <input
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder="e.g. What could a persistent dry cough mean?"
                aria-label="Ask a health question"
                className="flex-1 h-11 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                disabled={mutation.isPending}
              />
              <button
                type="submit"
                disabled={mutation.isPending}
                className="inline-flex h-11 items-center gap-2 rounded-md bg-gradient-primary px-4 text-sm font-medium text-primary-foreground shadow-soft disabled:opacity-60"
              >
                {mutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                Ask
              </button>
            </div>
          </form>

          <Disclaimer variant="compact" />
        </div>
      </div>
    </div>
  );
}
