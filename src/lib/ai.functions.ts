import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type StructuredResponse = {
  summary?: string;
  educational_info?: string;
  possibilities?: string[];
  self_care?: string[];
  when_to_seek_care?: string[];
  clinician_questions?: string[];
  disclaimer?: string;
  severity?: "routine" | "soon" | "urgent" | "emergency" | string;
};

export type AskResult = {
  sessionId: string;
  structured: StructuredResponse;
  severity: string;
};

const inputSchema = z.object({
  sessionId: z.string().uuid().optional(),
  message: z.string().trim().min(1, "Please enter a question.").max(4000),
  topic: z.enum(["general", "symptom", "medication", "lab", "appointment"]).default("general"),
  includeProfileContext: z.boolean().optional().default(false),
});

export const getAssistantStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { getConfiguredAiProvider } = await import("./ai.server");
    const provider = getConfiguredAiProvider();
    return {
      configured: provider !== null,
      provider,
    };
  });

export const askAssistant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => inputSchema.parse(d))
  .handler(async ({ data, context }) => {
    const {
      enforceRateLimit,
      callMedicalEducationAI,
      detectEmergencyRedFlags,
      EDUCATIONAL_DISCLAIMER,
    } = await import("./ai.server");

    enforceRateLimit(context.userId);

    // Optional consented profile context (only if user explicitly opted in)
    let profileContextNote = "";
    if (data.includeProfileContext) {
      const { data: profile } = await context.supabase
        .from("profiles")
        .select("age,sex,consent_accepted_at")
        .eq("id", context.userId)
        .maybeSingle();

      if (profile?.consent_accepted_at) {
        const parts: string[] = [];
        if (profile.age) parts.push(`Age: ${profile.age}`);
        if (profile.sex) parts.push(`Sex: ${profile.sex}`);
        if (parts.length > 0) {
          profileContextNote = `\n\n[User-consented general context: ${parts.join(", ")}]`;
        }
      }
    }

    // Ensure or verify session ownership
    let sessionId = data.sessionId;
    if (sessionId) {
      const { data: existing, error: verifyErr } = await context.supabase
        .from("chat_sessions")
        .select("id")
        .eq("id", sessionId)
        .eq("user_id", context.userId)
        .maybeSingle();
      if (verifyErr || !existing) {
        throw new Error("Conversation not found or access denied.");
      }
    } else {
      const { data: created, error: createErr } = await context.supabase
        .from("chat_sessions")
        .insert({
          user_id: context.userId,
          title: data.message.slice(0, 60),
          topic: data.topic,
        })
        .select("id")
        .single();
      if (createErr) throw createErr;
      sessionId = created.id;
    }

    // Load prior messages for context
    const { data: history } = await context.supabase
      .from("chat_messages")
      .select("role,content")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: true })
      .limit(16);

    const promptMessage = `${data.message}${profileContextNote}`;

    let structured: StructuredResponse;
    try {
      structured = await callMedicalEducationAI({
        history: (history ?? []).map((m) => ({
          role: m.role as "user" | "assistant" | "system",
          content: m.content,
        })),
        userMessage: promptMessage,
      });
    } catch (err) {
      // Even if the AI provider isn't configured or fails, still trigger deterministic red-flag safety alert if detected
      if (detectEmergencyRedFlags(data.message)) {
        structured = {
          summary:
            "Your message mentions symptoms that may require immediate emergency medical attention.",
          educational_info:
            "Please do not wait for an automated assistant when urgent or life-threatening symptoms may be present.",
          when_to_seek_care: [
            "Call your local emergency services immediately (911 in the US, 112 in the EU, 999 in the UK) or go to the nearest emergency department.",
          ],
          disclaimer: EDUCATIONAL_DISCLAIMER,
          severity: "emergency",
        };
      } else {
        throw err;
      }
    }

    // Persist user message and assistant response after successful generation
    const { error: userMsgErr } = await context.supabase.from("chat_messages").insert({
      session_id: sessionId,
      user_id: context.userId,
      role: "user",
      content: data.message,
    });
    if (userMsgErr) throw userMsgErr;

    const severity = (structured.severity ?? "routine") as
      "routine" | "soon" | "urgent" | "emergency";

    const { error: assistantMsgErr } = await context.supabase.from("chat_messages").insert({
      session_id: sessionId,
      user_id: context.userId,
      role: "assistant",
      content: JSON.stringify(structured),
      structured: structured as unknown as never,
      severity,
    });
    if (assistantMsgErr) throw assistantMsgErr;

    await context.supabase
      .from("chat_sessions")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", sessionId)
      .eq("user_id", context.userId);

    const result: AskResult = { sessionId, structured, severity };
    return result;
  });

export const listSessions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("chat_sessions")
      .select("id,title,topic,created_at,updated_at")
      .eq("user_id", context.userId)
      .order("updated_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    return data ?? [];
  });

export const getSessionMessages = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ sessionId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: session } = await context.supabase
      .from("chat_sessions")
      .select("id")
      .eq("id", data.sessionId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!session) {
      throw new Error("Conversation not found.");
    }

    const { data: msgs, error } = await context.supabase
      .from("chat_messages")
      .select("id,role,content,structured,severity,created_at")
      .eq("session_id", data.sessionId)
      .eq("user_id", context.userId)
      .order("created_at", { ascending: true });
    if (error) throw error;
    return msgs ?? [];
  });

export const deleteSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ sessionId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("chat_sessions")
      .delete()
      .eq("id", data.sessionId)
      .eq("user_id", context.userId);
    if (error) throw error;
    return { deleted: true };
  });
