import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const updateProfileSchema = z.object({
  display_name: z.string().trim().max(80).nullable().optional(),
  age: z.number().int().min(1).max(125).nullable().optional(),
  sex: z.enum(["female", "male", "intersex", "prefer_not_to_say", ""]).nullable().optional(),
  consent_accepted: z.boolean().optional(),
});

export const getProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("profiles")
      .select(
        "id,display_name,age,sex,locale,consent_accepted_at,onboarding_complete,created_at,updated_at",
      )
      .eq("id", context.userId)
      .maybeSingle();
    if (error) throw error;

    return {
      profile: data,
      email: context.userEmail,
    };
  });

export const updateProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => updateProfileSchema.parse(d))
  .handler(async ({ data, context }) => {
    const patch: Record<string, unknown> = {
      id: context.userId,
      onboarding_complete: true,
    };
    if (data.display_name !== undefined) patch.display_name = data.display_name || null;
    if (data.age !== undefined) patch.age = data.age;
    if (data.sex !== undefined) patch.sex = data.sex || null;
    if (data.consent_accepted !== undefined) {
      patch.consent_accepted_at = data.consent_accepted ? new Date().toISOString() : null;
    }

    const { data: saved, error } = await context.supabase
      .from("profiles")
      .upsert(patch as never, { onConflict: "id" })
      .select("id,display_name,age,sex,locale,consent_accepted_at,onboarding_complete,updated_at")
      .single();

    if (error) throw error;
    return saved;
  });

export const exportAllUserData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [profileRes, sessionsRes, messagesRes, appointmentsRes, labsRes, medsRes] =
      await Promise.all([
        context.supabase.from("profiles").select("*").eq("id", context.userId).maybeSingle(),
        context.supabase.from("chat_sessions").select("*").eq("user_id", context.userId),
        context.supabase.from("chat_messages").select("*").eq("user_id", context.userId),
        context.supabase.from("appointments").select("*").eq("user_id", context.userId),
        context.supabase.from("lab_results").select("*").eq("user_id", context.userId),
        context.supabase.from("medication_lookups").select("*").eq("user_id", context.userId),
      ]);

    return {
      exportedAt: new Date().toISOString(),
      account: {
        id: context.userId,
        email: context.userEmail,
      },
      profile: profileRes.data ?? null,
      chatSessions: sessionsRes.data ?? [],
      chatMessages: messagesRes.data ?? [],
      appointments: appointmentsRes.data ?? [],
      labResults: labsRes.data ?? [],
      medicationLookups: medsRes.data ?? [],
    };
  });

export const deleteUserHealthData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ deleteAccount: z.boolean().default(false) }).parse(d))
  .handler(async ({ data, context }) => {
    // Delete user-owned health records via RLS-authenticated client
    const tables = [
      "chat_messages",
      "chat_sessions",
      "appointments",
      "lab_results",
      "medication_lookups",
    ] as const;

    for (const table of tables) {
      const { error } = await context.supabase.from(table).delete().eq("user_id", context.userId);
      if (error) throw error;
    }

    await context.supabase
      .from("profiles")
      .update({
        age: null,
        sex: null,
        consent_accepted_at: null,
      })
      .eq("id", context.userId);

    if (data.deleteAccount) {
      const { isSupabaseAdminConfigured, supabaseAdmin } =
        await import("@/integrations/supabase/client.server");
      if (!isSupabaseAdminConfigured()) {
        return {
          healthDataDeleted: true,
          accountDeleted: false,
          message:
            "All saved health records were deleted. Complete auth account removal requires SUPABASE_SERVICE_ROLE_KEY to be configured on the server.",
        };
      }
      const { error: adminErr } = await supabaseAdmin.auth.admin.deleteUser(context.userId);
      if (adminErr) throw adminErr;
      return {
        healthDataDeleted: true,
        accountDeleted: true,
        message: "Your account and all associated health records have been permanently deleted.",
      };
    }

    return {
      healthDataDeleted: true,
      accountDeleted: false,
      message:
        "All saved conversations, symptom logs, labs, medications, and appointments have been deleted.",
    };
  });
