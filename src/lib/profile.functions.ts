import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  appointments,
  auditLog,
  chatMessages,
  chatSessions,
  labResults,
  medicationLookups,
  profiles,
  users,
} from "@/db/schema";
import { auth } from "@/lib/auth";
import { requireAuth } from "@/lib/auth-middleware";

export type ProfileRecord = {
  id: string;
  display_name: string | null;
  age: number | null;
  sex: string | null;
  locale: string | null;
  consent_accepted_at: string | null;
  onboarding_complete: boolean;
  created_at: string;
  updated_at: string;
};

function toProfileRecord(row: typeof profiles.$inferSelect): ProfileRecord {
  return {
    id: row.id,
    display_name: row.displayName,
    age: row.age,
    sex: row.sex,
    locale: row.locale,
    consent_accepted_at: row.consentAcceptedAt ? row.consentAcceptedAt.toISOString() : null,
    onboarding_complete: row.onboardingComplete,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

const updateProfileSchema = z.object({
  display_name: z.string().trim().max(80).nullable().optional(),
  age: z.number().int().min(1).max(125).nullable().optional(),
  sex: z.enum(["female", "male", "intersex", "prefer_not_to_say", ""]).nullable().optional(),
  consent_accepted: z.boolean().optional(),
});

export const getProfile = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const [row] = await db.select().from(profiles).where(eq(profiles.id, context.userId)).limit(1);

    return {
      profile: row ? toProfileRecord(row) : null,
      email: context.userEmail,
    };
  });

export const updateProfile = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d) => updateProfileSchema.parse(d))
  .handler(async ({ data, context }) => {
    const displayName = data.display_name !== undefined ? data.display_name || null : undefined;
    const sex = data.sex !== undefined ? data.sex || null : undefined;
    const consentAcceptedAt =
      data.consent_accepted !== undefined ? (data.consent_accepted ? new Date() : null) : undefined;

    const saved = await db.transaction(async (tx) => {
      const insertValues: typeof profiles.$inferInsert = {
        id: context.userId,
        onboardingComplete: true,
        ...(displayName !== undefined ? { displayName } : {}),
        ...(data.age !== undefined ? { age: data.age } : {}),
        ...(sex !== undefined ? { sex } : {}),
        ...(consentAcceptedAt !== undefined ? { consentAcceptedAt } : {}),
      };

      const updateSet: Partial<typeof profiles.$inferInsert> = {
        onboardingComplete: true,
        ...(displayName !== undefined ? { displayName } : {}),
        ...(data.age !== undefined ? { age: data.age } : {}),
        ...(sex !== undefined ? { sex } : {}),
        ...(consentAcceptedAt !== undefined ? { consentAcceptedAt } : {}),
      };

      const [row] = await tx
        .insert(profiles)
        .values(insertValues)
        .onConflictDoUpdate({
          target: profiles.id,
          set: updateSet,
        })
        .returning();

      if (displayName) {
        await tx.update(users).set({ name: displayName }).where(eq(users.id, context.userId));
      }

      await tx.insert(auditLog).values({
        userId: context.userId,
        action: "profile_updated",
        meta: {
          consentUpdated: data.consent_accepted !== undefined,
        },
      });

      return row;
    });

    return toProfileRecord(saved);
  });

export const exportAllUserData = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const [[profileRow], sessionsRows, messagesRows, appointmentsRows, labsRows, medsRows] =
      await Promise.all([
        db.select().from(profiles).where(eq(profiles.id, context.userId)).limit(1),
        db
          .select()
          .from(chatSessions)
          .where(eq(chatSessions.userId, context.userId))
          .orderBy(desc(chatSessions.updatedAt)),
        db.select().from(chatMessages).where(eq(chatMessages.userId, context.userId)),
        db.select().from(appointments).where(eq(appointments.userId, context.userId)),
        db
          .select()
          .from(labResults)
          .where(eq(labResults.userId, context.userId))
          .orderBy(desc(labResults.createdAt)),
        db
          .select()
          .from(medicationLookups)
          .where(eq(medicationLookups.userId, context.userId))
          .orderBy(desc(medicationLookups.createdAt)),
      ]);

    await db.insert(auditLog).values({
      userId: context.userId,
      action: "data_exported",
      meta: {
        sessionCount: sessionsRows.length,
        appointmentCount: appointmentsRows.length,
        labCount: labsRows.length,
        medicationCount: medsRows.length,
      },
    });

    return {
      exportedAt: new Date().toISOString(),
      account: {
        id: context.userId,
        email: context.userEmail,
        name: context.user.name,
      },
      profile: profileRow ? toProfileRecord(profileRow) : null,
      chatSessions: sessionsRows.map((s) => ({
        id: s.id,
        title: s.title,
        topic: s.topic,
        created_at: s.createdAt.toISOString(),
        updated_at: s.updatedAt.toISOString(),
      })),
      chatMessages: messagesRows.map((m) => ({
        id: m.id,
        session_id: m.sessionId,
        role: m.role,
        content: m.content,
        structured: m.structured,
        severity: m.severity,
        created_at: m.createdAt.toISOString(),
      })),
      appointments: appointmentsRows.map((a) => ({
        id: a.id,
        title: a.title,
        clinician: a.clinician,
        scheduled_for: a.scheduledFor ? a.scheduledFor.toISOString() : null,
        reason: a.reason,
        questions: a.questions,
        notes: a.notes,
        created_at: a.createdAt.toISOString(),
        updated_at: a.updatedAt.toISOString(),
      })),
      labResults: labsRows.map((l) => ({
        id: l.id,
        label: l.label,
        raw_input: l.rawInput,
        explanation: l.explanation,
        created_at: l.createdAt.toISOString(),
      })),
      medicationLookups: medsRows.map((m) => ({
        id: m.id,
        medication: m.medication,
        info: m.info,
        created_at: m.createdAt.toISOString(),
      })),
    };
  });

export const deleteUserHealthData = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d) => z.object({ deleteAccount: z.boolean().default(false) }).parse(d))
  .handler(async ({ data, context }) => {
    if (data.deleteAccount) {
      const request = getRequest();
      if (request?.headers) {
        try {
          await auth.api.signOut({ headers: request.headers });
        } catch {
          // Best-effort cookie clearing before user record removal
        }
      }

      await db.transaction(async (tx) => {
        await tx.insert(auditLog).values({
          userId: context.userId,
          action: "account_deleted",
          meta: { selfService: true },
        });
        await tx.delete(users).where(eq(users.id, context.userId));
      });

      return {
        healthDataDeleted: true,
        accountDeleted: true,
        message: "Your account and all associated health records have been permanently deleted.",
      };
    }

    await db.transaction(async (tx) => {
      await tx.delete(chatMessages).where(eq(chatMessages.userId, context.userId));
      await tx.delete(chatSessions).where(eq(chatSessions.userId, context.userId));
      await tx.delete(appointments).where(eq(appointments.userId, context.userId));
      await tx.delete(labResults).where(eq(labResults.userId, context.userId));
      await tx.delete(medicationLookups).where(eq(medicationLookups.userId, context.userId));

      await tx
        .update(profiles)
        .set({
          age: null,
          sex: null,
          consentAcceptedAt: null,
        })
        .where(eq(profiles.id, context.userId));

      await tx.insert(auditLog).values({
        userId: context.userId,
        action: "health_data_deleted",
        meta: { selfService: true },
      });
    });

    return {
      healthDataDeleted: true,
      accountDeleted: false,
      message:
        "All saved conversations, symptom logs, labs, medications, and appointments have been deleted.",
    };
  });
