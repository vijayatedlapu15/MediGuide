import { createServerFn } from "@tanstack/react-start";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { appointments } from "@/db/schema";
import { requireAuth } from "@/lib/auth-middleware";

export type AppointmentNotesPayload = {
  concerns?: string;
  symptoms?: string;
  medicalHistory?: string;
  medicationNotes?: string;
  labNotes?: string;
  summary?: string;
};

export type AppointmentRecord = {
  id: string;
  title: string;
  clinician: string | null;
  scheduled_for: string | null;
  reason: string | null;
  questions: string[];
  details: AppointmentNotesPayload;
  created_at: string;
  updated_at: string;
};

export function parseAppointmentNotes(raw: string | null): AppointmentNotesPayload {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as AppointmentNotesPayload;
    if (parsed && typeof parsed === "object") return parsed;
  } catch {
    return { summary: raw };
  }
  return {};
}

function toAppointmentRecord(row: typeof appointments.$inferSelect): AppointmentRecord {
  return {
    id: row.id,
    title: row.title,
    clinician: row.clinician,
    scheduled_for: row.scheduledFor ? row.scheduledFor.toISOString() : null,
    reason: row.reason,
    questions: Array.isArray(row.questions) ? row.questions.map(String) : [],
    details: parseAppointmentNotes(row.notes),
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function parseScheduledDate(raw: string | null | undefined): Date | null {
  if (!raw || !raw.trim()) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Please enter a valid appointment date and time.");
  }
  return parsed;
}

const detailsSchema = z.object({
  concerns: z.string().max(2000).optional().default(""),
  symptoms: z.string().max(2000).optional().default(""),
  medicalHistory: z.string().max(2000).optional().default(""),
  medicationNotes: z.string().max(2000).optional().default(""),
  labNotes: z.string().max(2000).optional().default(""),
  summary: z.string().max(5000).optional().default(""),
});

const createAppointmentSchema = z.object({
  title: z.string().trim().min(1, "Appointment title is required.").max(160),
  clinician: z.string().trim().max(120).optional().default(""),
  scheduledFor: z.string().optional().default(""),
  reason: z.string().trim().max(500).optional().default(""),
  details: detailsSchema.optional().default({
    concerns: "",
    symptoms: "",
    medicalHistory: "",
    medicationNotes: "",
    labNotes: "",
    summary: "",
  }),
});

const updateAppointmentSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).max(160).optional(),
  clinician: z.string().trim().max(120).nullable().optional(),
  scheduledFor: z.string().nullable().optional(),
  reason: z.string().trim().max(500).nullable().optional(),
  questions: z.array(z.string().trim().min(1).max(400)).max(25).optional(),
  details: detailsSchema.optional(),
});

function buildFallbackSummary(a: {
  title: string;
  clinician: string | null;
  scheduled_for: string | null;
  reason: string | null;
  details: AppointmentNotesPayload;
}): { summary: string; questions: string[] } {
  const lines: string[] = [];
  lines.push(`Visit Focus: ${a.title}${a.clinician ? ` with ${a.clinician}` : ""}`);
  if (a.scheduled_for) {
    lines.push(`Scheduled: ${new Date(a.scheduled_for).toLocaleString()}`);
  }
  if (a.reason) lines.push(`Primary Reason: ${a.reason}`);
  if (a.details.concerns) lines.push(`Key Concerns: ${a.details.concerns}`);
  if (a.details.symptoms) lines.push(`Symptoms & Timeline: ${a.details.symptoms}`);
  if (a.details.medicalHistory) lines.push(`Relevant History: ${a.details.medicalHistory}`);
  if (a.details.medicationNotes) lines.push(`Current Medications: ${a.details.medicationNotes}`);
  if (a.details.labNotes) lines.push(`Lab Report Notes: ${a.details.labNotes}`);

  const questions: string[] = [
    "Based on my main concerns and timeline, what are the most likely explanations to consider?",
    "Do you recommend any tests, screenings, or follow-up evaluations?",
  ];
  if (a.details.symptoms) {
    questions.push("What warning signs or changes in my symptoms should prompt earlier follow-up?");
  }
  if (a.details.medicationNotes) {
    questions.push(
      "Are there any interactions or side effects with my current medications to keep in mind?",
    );
  }
  if (a.details.labNotes) {
    questions.push("How should we interpret my recent lab findings in light of how I'm feeling?");
  }
  questions.push("What are our next steps and when should I schedule a follow-up?");

  return { summary: lines.join("\n"), questions };
}

export const listAppointments = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const rows = await db
      .select()
      .from(appointments)
      .where(eq(appointments.userId, context.userId))
      .orderBy(sql`${appointments.scheduledFor} ASC NULLS LAST`);

    return rows.map(toAppointmentRecord);
  });

export const createAppointment = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d) => createAppointmentSchema.parse(d))
  .handler(async ({ data, context }) => {
    const scheduledDate = parseScheduledDate(data.scheduledFor);

    const [inserted] = await db
      .insert(appointments)
      .values({
        userId: context.userId,
        title: data.title,
        clinician: data.clinician || null,
        scheduledFor: scheduledDate,
        reason: data.reason || null,
        notes: JSON.stringify(data.details),
        questions: [],
      })
      .returning();

    return toAppointmentRecord(inserted);
  });

export const updateAppointment = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d) => updateAppointmentSchema.parse(d))
  .handler(async ({ data, context }) => {
    const patch: Partial<typeof appointments.$inferInsert> = {};
    if (data.title !== undefined) patch.title = data.title;
    if (data.clinician !== undefined) patch.clinician = data.clinician || null;
    if (data.scheduledFor !== undefined) {
      patch.scheduledFor = parseScheduledDate(data.scheduledFor);
    }
    if (data.reason !== undefined) patch.reason = data.reason || null;
    if (data.questions !== undefined) patch.questions = data.questions;
    if (data.details !== undefined) patch.notes = JSON.stringify(data.details);

    const [updated] = await db
      .update(appointments)
      .set(patch)
      .where(and(eq(appointments.id, data.id), eq(appointments.userId, context.userId)))
      .returning();

    if (!updated) {
      throw new Error("Appointment not found or access denied.");
    }

    return toAppointmentRecord(updated);
  });

export const deleteAppointment = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const deleted = await db
      .delete(appointments)
      .where(and(eq(appointments.id, data.id), eq(appointments.userId, context.userId)))
      .returning({ id: appointments.id });

    if (deleted.length === 0) {
      throw new Error("Appointment not found or access denied.");
    }
    return { deleted: true };
  });

export const generateAppointmentPrep = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const [row] = await db
      .select()
      .from(appointments)
      .where(and(eq(appointments.id, data.id), eq(appointments.userId, context.userId)))
      .limit(1);

    if (!row) {
      throw new Error("Appointment not found.");
    }

    const details = parseAppointmentNotes(row.notes);
    const { getConfiguredAiProvider, callMedicalEducationAI, enforceRateLimit } =
      await import("./ai.server");

    enforceRateLimit(context.userId);

    const fallback = buildFallbackSummary({
      title: row.title,
      clinician: row.clinician,
      scheduled_for: row.scheduledFor ? row.scheduledFor.toISOString() : null,
      reason: row.reason,
      details,
    });

    let summary = fallback.summary;
    let questions = fallback.questions;

    if (getConfiguredAiProvider()) {
      try {
        const ai = await callMedicalEducationAI({
          history: [],
          systemPrompt: `You are MediGuide AI helping a patient organize notes for a clinician visit.
STRICT RULES:
- Organize ONLY the information provided by the user into a concise, respectful, clinician-ready summary. Never invent symptoms, labs, or diagnoses.
- Provide 6-10 clear, practical questions the patient can ask their clinician.
- Respond with ONLY valid JSON:
{
  "summary": string,
  "clinician_questions": string[],
  "severity": "routine"
}`,
          userMessage: `Appointment: ${row.title}
Clinician: ${row.clinician || "Not specified"}
Reason: ${row.reason || "Not specified"}
Health concerns: ${details.concerns || "Not specified"}
Symptoms: ${details.symptoms || "Not specified"}
Medical history: ${details.medicalHistory || "Not specified"}
Medication notes: ${details.medicationNotes || "Not specified"}
Lab notes: ${details.labNotes || "Not specified"}`,
        });

        if (ai.summary) summary = ai.summary;
        if (ai.clinician_questions && ai.clinician_questions.length > 0) {
          questions = ai.clinician_questions;
        }
      } catch {
        // Fallback summary & questions remain available
      }
    }

    const updatedDetails: AppointmentNotesPayload = { ...details, summary };
    const [saved] = await db
      .update(appointments)
      .set({
        notes: JSON.stringify(updatedDetails),
        questions,
      })
      .where(and(eq(appointments.id, row.id), eq(appointments.userId, context.userId)))
      .returning();

    if (!saved) {
      throw new Error("Appointment not found or access denied.");
    }

    return toAppointmentRecord(saved);
  });
