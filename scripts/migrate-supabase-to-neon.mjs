#!/usr/bin/env node
/**
 * Idempotent Supabase PostgreSQL -> Neon PostgreSQL + Better Auth migration script.
 *
 * SAFETY DEFAULTS:
 * - Defaults to --dry-run (reads and validates without writing to Neon).
 * - Requires --execute AND --confirm-target to write data.
 * - Never prints connection strings, passwords, or password hashes.
 *
 * Environment variables:
 * - SUPABASE_DATABASE_URL : Direct/Session Postgres connection string to source Supabase DB
 *                           (must have read access to auth.users, auth.identities, and public.*)
 * - NEON_TARGET_DATABASE_URL (or DATABASE_URL_UNPOOLED / DATABASE_URL): Target Neon Postgres URL
 *
 * Usage:
 *   node scripts/migrate-supabase-to-neon.mjs --dry-run
 *   node scripts/migrate-supabase-to-neon.mjs --execute --confirm-target
 *   node scripts/migrate-supabase-to-neon.mjs --verify
 */

import pg from "pg";

const { Pool } = pg;

const args = new Set(process.argv.slice(2));
const isExecute = args.has("--execute");
const isVerify = args.has("--verify");
const isConfirmed = args.has("--confirm-target");
const allowExisting = args.has("--update-existing");
const mode = isVerify ? "verify" : isExecute ? "execute" : "dry-run";

function getRequiredEnv(names) {
  for (const name of names) {
    const val = process.env[name]?.trim();
    if (val) return { name, value: val };
  }
  throw new Error(`Missing required environment variable (${names.join(" or ")}).`);
}

function getSafeHost(connectionString) {
  try {
    return new URL(connectionString).host;
  } catch {
    return "<invalid-url>";
  }
}

function extractDisplayName(userRow) {
  const meta =
    userRow.raw_user_meta_data && typeof userRow.raw_user_meta_data === "object"
      ? userRow.raw_user_meta_data
      : {};
  const candidate =
    meta.full_name ||
    meta.name ||
    meta.display_name ||
    (userRow.email ? userRow.email.split("@")[0] : null);
  return candidate ? String(candidate).trim() || "MediGuide User" : "MediGuide User";
}

function extractAvatarUrl(userRow) {
  const meta =
    userRow.raw_user_meta_data && typeof userRow.raw_user_meta_data === "object"
      ? userRow.raw_user_meta_data
      : {};
  const url = meta.avatar_url || meta.picture || null;
  return typeof url === "string" && url.trim() ? url.trim() : null;
}

async function fetchSourceSnapshot(src) {
  const [
    usersRes,
    identitiesRes,
    profilesRes,
    rolesRes,
    sessionsRes,
    messagesRes,
    appointmentsRes,
    labsRes,
    medsRes,
    auditRes,
  ] = await Promise.all([
    src.query(
      `SELECT id, email, email_confirmed_at, encrypted_password, raw_user_meta_data,
              created_at, updated_at, deleted_at
         FROM auth.users
        WHERE deleted_at IS NULL AND email IS NOT NULL
        ORDER BY created_at ASC`,
    ),
    src.query(
      `SELECT id, user_id, provider, provider_id, identity_data, created_at, updated_at
         FROM auth.identities
        WHERE provider IN ('google', 'email')
        ORDER BY created_at ASC`,
    ),
    src.query(
      `SELECT id, display_name, age, sex, locale, consent_accepted_at, onboarding_complete, created_at, updated_at
         FROM public.profiles`,
    ),
    src.query(`SELECT id, user_id, role, created_at FROM public.user_roles`),
    src.query(`SELECT id, user_id, title, topic, created_at, updated_at FROM public.chat_sessions`),
    src.query(
      `SELECT id, session_id, user_id, role, content, structured, severity, created_at
         FROM public.chat_messages`,
    ),
    src.query(
      `SELECT id, user_id, title, clinician, scheduled_for, reason, questions, notes, created_at, updated_at
         FROM public.appointments`,
    ),
    src.query(
      `SELECT id, user_id, label, raw_input, explanation, created_at FROM public.lab_results`,
    ),
    src.query(`SELECT id, user_id, medication, info, created_at FROM public.medication_lookups`),
    src.query(`SELECT id, user_id, action, meta, created_at FROM public.audit_log`),
  ]);

  return {
    users: usersRes.rows,
    identities: identitiesRes.rows,
    profiles: profilesRes.rows,
    userRoles: rolesRes.rows,
    chatSessions: sessionsRes.rows,
    chatMessages: messagesRes.rows,
    appointments: appointmentsRes.rows,
    labResults: labsRes.rows,
    medicationLookups: medsRes.rows,
    auditLog: auditRes.rows,
  };
}

async function getTargetCounts(dst) {
  const queries = [
    ["user", `SELECT count(*)::int AS c FROM "user"`],
    ["account", `SELECT count(*)::int AS c FROM "account"`],
    ["profiles", `SELECT count(*)::int AS c FROM public.profiles`],
    ["user_roles", `SELECT count(*)::int AS c FROM public.user_roles`],
    ["chat_sessions", `SELECT count(*)::int AS c FROM public.chat_sessions`],
    ["chat_messages", `SELECT count(*)::int AS c FROM public.chat_messages`],
    ["appointments", `SELECT count(*)::int AS c FROM public.appointments`],
    ["lab_results", `SELECT count(*)::int AS c FROM public.lab_results`],
    ["medication_lookups", `SELECT count(*)::int AS c FROM public.medication_lookups`],
    ["audit_log", `SELECT count(*)::int AS c FROM public.audit_log`],
  ];
  const counts = {};
  for (const [label, sql] of queries) {
    const res = await dst.query(sql);
    counts[label] = res.rows[0]?.c ?? 0;
  }
  return counts;
}

async function run() {
  const srcEnv = getRequiredEnv(["SUPABASE_DATABASE_URL"]);
  const dstEnv = getRequiredEnv([
    "NEON_TARGET_DATABASE_URL",
    "DATABASE_URL_UNPOOLED",
    "DATABASE_URL",
  ]);

  console.log(`Mode: ${mode}`);
  console.log(`Source host (${srcEnv.name}): ${getSafeHost(srcEnv.value)}`);
  console.log(`Target host (${dstEnv.name}): ${getSafeHost(dstEnv.value)}`);

  if (mode === "execute" && !isConfirmed) {
    throw new Error("Refusing --execute without --confirm-target flag.");
  }

  const srcPool = new Pool({
    connectionString: srcEnv.value,
    ssl: { rejectUnauthorized: false },
  });
  const dstPool = new Pool({
    connectionString: dstEnv.value,
    ssl: { rejectUnauthorized: false },
  });

  try {
    const snapshot = await fetchSourceSnapshot(srcPool);
    const credentialUsers = snapshot.users.filter(
      (u) => typeof u.encrypted_password === "string" && u.encrypted_password.startsWith("$2"),
    );
    const googleIdentities = snapshot.identities.filter((i) => i.provider === "google");
    const googleOnlyCount = snapshot.users.filter(
      (u) =>
        !(typeof u.encrypted_password === "string" && u.encrypted_password.startsWith("$2")) &&
        googleIdentities.some((g) => g.user_id === u.id),
    ).length;

    console.log("Source counts:", {
      users: snapshot.users.length,
      usersWithBcryptHash: credentialUsers.length,
      googleIdentities: googleIdentities.length,
      googleOnlyUsers: googleOnlyCount,
      profiles: snapshot.profiles.length,
      userRoles: snapshot.userRoles.length,
      chatSessions: snapshot.chatSessions.length,
      chatMessages: snapshot.chatMessages.length,
      appointments: snapshot.appointments.length,
      labResults: snapshot.labResults.length,
      medicationLookups: snapshot.medicationLookups.length,
      auditLog: snapshot.auditLog.length,
    });

    if (mode === "dry-run") {
      const targetBefore = await getTargetCounts(dstPool);
      console.log("Target current counts (dry-run, no writes performed):", targetBefore);
      return;
    }

    if (mode === "verify") {
      const targetCounts = await getTargetCounts(dstPool);
      const orphanRes = await dstPool.query(`
        SELECT
          (SELECT count(*)::int FROM "account" a LEFT JOIN "user" u ON u.id = a.user_id WHERE u.id IS NULL) AS orphan_accounts,
          (SELECT count(*)::int FROM public.profiles p LEFT JOIN "user" u ON u.id = p.id WHERE u.id IS NULL) AS orphan_profiles,
          (SELECT count(*)::int FROM public.user_roles r LEFT JOIN "user" u ON u.id = r.user_id WHERE u.id IS NULL) AS orphan_roles,
          (SELECT count(*)::int FROM public.chat_sessions s LEFT JOIN "user" u ON u.id = s.user_id WHERE u.id IS NULL) AS orphan_sessions,
          (SELECT count(*)::int FROM public.chat_messages m LEFT JOIN public.chat_sessions s ON s.id = m.session_id WHERE s.id IS NULL) AS orphan_messages,
          (SELECT count(*)::int FROM public.appointments a LEFT JOIN "user" u ON u.id = a.user_id WHERE u.id IS NULL) AS orphan_appointments,
          (SELECT count(*)::int FROM public.lab_results l LEFT JOIN "user" u ON u.id = l.user_id WHERE u.id IS NULL) AS orphan_labs,
          (SELECT count(*)::int FROM public.medication_lookups m LEFT JOIN "user" u ON u.id = m.user_id WHERE u.id IS NULL) AS orphan_medications
      `);
      const orphans = orphanRes.rows[0] ?? {};
      console.log("Target counts:", targetCounts);
      console.log("Integrity checks:", orphans);
      const hasOrphans = Object.values(orphans).some((v) => Number(v) > 0);
      if (hasOrphans) {
        throw new Error("Verification failed: orphaned records detected in target database.");
      }
      return;
    }

    // Execute mode inside an explicit transaction
    const client = await dstPool.connect();
    try {
      await client.query("BEGIN");

      const validUserIds = new Set(snapshot.users.map((u) => u.id));
      const conflictClause = allowExisting
        ? "DO UPDATE SET name = EXCLUDED.name, email_verified = EXCLUDED.email_verified, image = EXCLUDED.image, updated_at = EXCLUDED.updated_at"
        : "DO NOTHING";

      for (const u of snapshot.users) {
        const email = String(u.email).trim().toLowerCase();
        await client.query(
          `INSERT INTO "user" (id, name, email, email_verified, image, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) ${conflictClause}`,
          [
            u.id,
            extractDisplayName(u),
            email,
            Boolean(u.email_confirmed_at),
            extractAvatarUrl(u),
            u.created_at,
            u.updated_at ?? u.created_at,
          ],
        );

        if (typeof u.encrypted_password === "string" && u.encrypted_password.startsWith("$2")) {
          const existingCred = await client.query(
            `SELECT id FROM "account" WHERE user_id = $1 AND provider_id = 'credential' LIMIT 1`,
            [u.id],
          );
          if (existingCred.rowCount === 0) {
            await client.query(
              `INSERT INTO "account" (account_id, provider_id, user_id, password, created_at, updated_at)
               VALUES ($1, 'credential', $2, $3, $4, $5)`,
              [u.id, u.id, u.encrypted_password, u.created_at, u.updated_at ?? u.created_at],
            );
          }
        }
      }

      for (const ident of googleIdentities) {
        if (!validUserIds.has(ident.user_id)) continue;
        const data =
          ident.identity_data && typeof ident.identity_data === "object" ? ident.identity_data : {};
        const accountId = String(data.sub || ident.provider_id || ident.user_id);
        const existingGoogle = await client.query(
          `SELECT id FROM "account" WHERE user_id = $1 AND provider_id = 'google' AND account_id = $2 LIMIT 1`,
          [ident.user_id, accountId],
        );
        if (existingGoogle.rowCount === 0) {
          await client.query(
            `INSERT INTO "account" (account_id, provider_id, user_id, created_at, updated_at)
             VALUES ($1, 'google', $2, $3, $4)`,
            [accountId, ident.user_id, ident.created_at, ident.updated_at ?? ident.created_at],
          );
        }
      }

      for (const p of snapshot.profiles) {
        if (!validUserIds.has(p.id)) continue;
        await client.query(
          `INSERT INTO public.profiles (id, display_name, age, sex, locale, consent_accepted_at, onboarding_complete, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (id) DO NOTHING`,
          [
            p.id,
            p.display_name,
            p.age,
            p.sex,
            p.locale ?? "en",
            p.consent_accepted_at,
            Boolean(p.onboarding_complete),
            p.created_at,
            p.updated_at ?? p.created_at,
          ],
        );
      }

      for (const r of snapshot.userRoles) {
        if (!validUserIds.has(r.user_id)) continue;
        await client.query(
          `INSERT INTO public.user_roles (id, user_id, role, created_at)
           VALUES ($1, $2, $3::public.app_role, $4)
           ON CONFLICT (user_id, role) DO NOTHING`,
          [r.id, r.user_id, r.role, r.created_at],
        );
      }

      const validSessionIds = new Set();
      for (const s of snapshot.chatSessions) {
        if (!validUserIds.has(s.user_id)) continue;
        validSessionIds.add(s.id);
        await client.query(
          `INSERT INTO public.chat_sessions (id, user_id, title, topic, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (id) DO NOTHING`,
          [s.id, s.user_id, s.title, s.topic, s.created_at, s.updated_at ?? s.created_at],
        );
      }

      for (const m of snapshot.chatMessages) {
        if (!validUserIds.has(m.user_id) || !validSessionIds.has(m.session_id)) continue;
        await client.query(
          `INSERT INTO public.chat_messages (id, session_id, user_id, role, content, structured, severity, created_at)
           VALUES ($1, $2, $3, $4::public.chat_role, $5, $6::jsonb, $7::public.severity, $8)
           ON CONFLICT (id) DO NOTHING`,
          [
            m.id,
            m.session_id,
            m.user_id,
            m.role,
            m.content,
            m.structured ? JSON.stringify(m.structured) : null,
            m.severity ?? null,
            m.created_at,
          ],
        );
      }

      for (const a of snapshot.appointments) {
        if (!validUserIds.has(a.user_id)) continue;
        await client.query(
          `INSERT INTO public.appointments (id, user_id, title, clinician, scheduled_for, reason, questions, notes, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)
           ON CONFLICT (id) DO NOTHING`,
          [
            a.id,
            a.user_id,
            a.title,
            a.clinician,
            a.scheduled_for,
            a.reason,
            JSON.stringify(a.questions ?? []),
            a.notes,
            a.created_at,
            a.updated_at ?? a.created_at,
          ],
        );
      }

      for (const l of snapshot.labResults) {
        if (!validUserIds.has(l.user_id)) continue;
        await client.query(
          `INSERT INTO public.lab_results (id, user_id, label, raw_input, explanation, created_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6)
           ON CONFLICT (id) DO NOTHING`,
          [
            l.id,
            l.user_id,
            l.label,
            l.raw_input,
            l.explanation ? JSON.stringify(l.explanation) : null,
            l.created_at,
          ],
        );
      }

      for (const m of snapshot.medicationLookups) {
        if (!validUserIds.has(m.user_id)) continue;
        await client.query(
          `INSERT INTO public.medication_lookups (id, user_id, medication, info, created_at)
           VALUES ($1, $2, $3, $4::jsonb, $5)
           ON CONFLICT (id) DO NOTHING`,
          [m.id, m.user_id, m.medication, m.info ? JSON.stringify(m.info) : null, m.created_at],
        );
      }

      for (const log of snapshot.auditLog) {
        const uid = log.user_id && validUserIds.has(log.user_id) ? log.user_id : null;
        await client.query(
          `INSERT INTO public.audit_log (id, user_id, action, meta, created_at)
           VALUES ($1, $2, $3, $4::jsonb, $5)
           ON CONFLICT (id) DO NOTHING`,
          [log.id, uid, log.action, log.meta ? JSON.stringify(log.meta) : null, log.created_at],
        );
      }

      await client.query("COMMIT");
      const targetAfter = await getTargetCounts(dstPool);
      console.log("Migration committed successfully. Target counts:", targetAfter);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  } finally {
    await srcPool.end();
    await dstPool.end();
  }
}

run().catch((err) => {
  console.error("Migration failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
