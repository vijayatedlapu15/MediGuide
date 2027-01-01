import { createServerFn } from "@tanstack/react-start";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { chatMessages, chatSessions, profiles, type JsonValue } from "@/db/schema";
import { requireAuth } from "@/lib/auth-middleware";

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

export type ChatSessionSummary = {
  id: string;
  title: string;
  topic: string | null;
  created_at: string;
  updated_at: string;
};

export type ChatMessageItem = {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  structured: JsonValue | null;
  severity: string | null;
  created_at: string;
};

const inputSchema = z.object({
  sessionId: z.string().uuid().optional(),
  message: z.string().trim().min(1, "Please enter a question.").max(4000),
  topic: z.enum(["general", "symptom", "medication", "lab", "appointment"]).default("general"),
  includeProfileContext: z.boolean().optional().default(false),
});

export const getAssistantStatus = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async () => {
    const { getConfiguredAiProvider } = await import("./ai.server");
    const provider = getConfiguredAiProvider();
    return {
      configured: provider !== null,
      provider,
    };
  });

export const askAssistant = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d) => inputSchema.parse(d))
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
      const [profile] = await db
        .select({
          age: profiles.age,
          sex: profiles.sex,
          consentAcceptedAt: profiles.consentAcceptedAt,
        })
        .from(profiles)
        .where(eq(profiles.id, context.userId))
        .limit(1);

      if (profile?.consentAcceptedAt) {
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
      const [existing] = await db
        .select({ id: chatSessions.id })
        .from(chatSessions)
        .where(and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, context.userId)))
        .limit(1);
      if (!existing) {
        throw new Error("Conversation not found or access denied.");
      }
    } else {
      const [created] = await db
        .insert(chatSessions)
        .values({
          userId: context.userId,
          title: data.message.slice(0, 60),
          topic: data.topic,
        })
        .returning({ id: chatSessions.id });
      sessionId = created.id;
    }

    // Load prior messages for context
    const history = await db
      .select({
        role: chatMessages.role,
        content: chatMessages.content,
      })
      .from(chatMessages)
      .where(and(eq(chatMessages.sessionId, sessionId), eq(chatMessages.userId, context.userId)))
      .orderBy(asc(chatMessages.createdAt))
      .limit(16);

    const promptMessage = `${data.message}${profileContextNote}`;

    let structured: StructuredResponse;
    try {
      structured = await callMedicalEducationAI({
        history: history.map((m) => ({
          role: m.role,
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

    const severity = (structured.severity ?? "routine") as
      "routine" | "soon" | "urgent" | "emergency";

    // Persist user message, assistant response, and session timestamp atomically
    await db.transaction(async (tx) => {
      await tx.insert(chatMessages).values({
        sessionId,
        userId: context.userId,
        role: "user",
        content: data.message,
      });

      await tx.insert(chatMessages).values({
        sessionId,
        userId: context.userId,
        role: "assistant",
        content: JSON.stringify(structured),
        structured: structured as JsonValue,
        severity,
      });

      await tx
        .update(chatSessions)
        .set({ updatedAt: new Date() })
        .where(and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, context.userId)));
    });

    const result: AskResult = { sessionId, structured, severity };
    return result;
  });

export const listSessions = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const rows = await db
      .select({
        id: chatSessions.id,
        title: chatSessions.title,
        topic: chatSessions.topic,
        createdAt: chatSessions.createdAt,
        updatedAt: chatSessions.updatedAt,
      })
      .from(chatSessions)
      .where(eq(chatSessions.userId, context.userId))
      .orderBy(desc(chatSessions.updatedAt))
      .limit(50);

    return rows.map((r): ChatSessionSummary => ({
      id: r.id,
      title: r.title,
      topic: r.topic,
      created_at: r.createdAt.toISOString(),
      updated_at: r.updatedAt.toISOString(),
    }));
  });

export const getSessionMessages = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator((d) => z.object({ sessionId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const [session] = await db
      .select({ id: chatSessions.id })
      .from(chatSessions)
      .where(and(eq(chatSessions.id, data.sessionId), eq(chatSessions.userId, context.userId)))
      .limit(1);

    if (!session) {
      throw new Error("Conversation not found.");
    }

    const msgs = await db
      .select({
        id: chatMessages.id,
        role: chatMessages.role,
        content: chatMessages.content,
        structured: chatMessages.structured,
        severity: chatMessages.severity,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .where(
        and(eq(chatMessages.sessionId, data.sessionId), eq(chatMessages.userId, context.userId)),
      )
      .orderBy(asc(chatMessages.createdAt));

    return msgs.map((m): ChatMessageItem => ({
      id: m.id,
      role: m.role,
      content: m.content,
      structured: m.structured,
      severity: m.severity,
      created_at: m.createdAt.toISOString(),
    }));
  });

export const deleteSession = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d) => z.object({ sessionId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const deleted = await db
      .delete(chatSessions)
      .where(and(eq(chatSessions.id, data.sessionId), eq(chatSessions.userId, context.userId)))
      .returning({ id: chatSessions.id });

    if (deleted.length === 0) {
      throw new Error("Conversation not found or access denied.");
    }
    return { deleted: true };
  });
