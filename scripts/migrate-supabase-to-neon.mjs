#!/usr/bin/env node
/**
 * Idempotent Supabase PostgreSQL -> Neon PostgreSQL + Better Auth migration script.
 *
 * SAFETY DEFAULTS:
 * - Defaults to --dry-run (reads and validates without writing to Neon).
 * - Requires --execute AND --confirm-target to write data.
 * - Blocks accidental execution against non-development/production Neon targets
 *   unless BOTH --allow-production AND --confirm-production are explicitly passed.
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

import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Pool } = pg;

export const DEV_ENDPOINT_PREFIXES = ["ep-tiny-cake-bs6jznmm"];
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export function parseMigrationFlags(argv = process.argv.slice(2)) {
  const args = new Set(argv);
  const isExecute = args.has("--execute");
  const isVerify = args.has("--verify");
  const isConfirmed = args.has("--confirm-target");
  const allowExisting = args.has("--update-existing");
  const allowProduction = args.has("--allow-production");
  const confirmProduction = args.has("--confirm-production");
  const mode = isVerify ? "verify" : isExecute ? "execute" : "dry-run";
  return {
    mode,
    isExecute,
    isVerify,
    isConfirmed,
    allowExisting,
    allowProduction,
    confirmProduction,
  };
}

export function getRequiredEnv(names, env = process.env) {
  for (const name of names) {
    const val = env[name]?.trim();
    if (val) return { name, value: val };
  }
  throw new Error(`Missing required environment variable (${names.join(" or ")}).`);
}

export function getSafeHost(connectionString) {
  try {
    return new URL(connectionString).hostname;
  } catch {
    return "<invalid-url>";
  }
}

export function isKnownDevelopmentHost(hostname) {
  const lower = String(hostname || "").toLowerCase();
  if (!lower || lower === "<invalid-url>") return false;
  if (LOCAL_HOSTS.has(lower)) return true;
  return DEV_ENDPOINT_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function assertSafeMigrationTarget({
  mode,
  sourceUrl,
  targetUrl,
  flags,
  env = process.env,
}) {
  const sourceHost = getSafeHost(sourceUrl);
  const targetHost = getSafeHost(targetUrl);

  if (targetHost === "<invalid-url>" || sourceHost === "<invalid-url>") {
    throw new Error("Invalid source or target PostgreSQL connection URL.");
  }

  if (sourceHost === targetHost && sourceUrl === targetUrl) {
    throw new Error("Refusing migration: source and target database URLs are identical.");
  }

  if (mode !== "execute") return;

  if (!flags.isConfirmed) {
    throw new Error("Refusing --execute without --confirm-target flag.");
  }

  const prodEnvDetected =
    env.NODE_ENV === "production" ||
    env.VERCEL_ENV === "production" ||
    env.NEON_TARGET_ENV === "production";
  const devTarget = isKnownDevelopmentHost(targetHost);

  if (!devTarget || prodEnvDetected) {
    if (!flags.allowProduction || !flags.confirmProduction) {
      throw new Error(
        `Safety block: target host "${targetHost}" is not a recognized development branch endpoint (or production environment flags are active). Pass BOTH --allow-production AND --confirm-production only when executing an approved production migration.`,
      );
    }
  }
}

export function serializeJsonb(value, fallback = null) {
  if (value === undefined || value === null) return fallback;
  return JSON.stringify(value);
}

export function extractDisplayName(userRow) {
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

export function extractAvatarUrl(userRow) {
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
    [
      "credential_accounts",
      `SELECT count(*)::int AS c FROM "account" WHERE provider_id = 'credential'`,
    ],
    ["google_accounts", `SELECT count(*)::int AS c FROM "account" WHERE provider_id = 'google'`],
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

async function detectEmailConflicts(dst, sourceUsers) {
  const existing = await dst.query(`SELECT id, lower(email) AS email FROM "user"`);
  const existingByEmail = new Map(existing.rows.map((r) => [r.email, r.id]));
  const conflicts = [];
  for (const u of sourceUsers) {
    const email = String(u.email).trim().toLowerCase();
    const targetId = existingByEmail.get(email);
    if (targetId && targetId !== u.id) {
      conflicts.push({ email, sourceId: u.id, existingTargetId: targetId });
    }
  }
  return conflicts;
}

export async function run() {
  const flags = parseMigrationFlags(process.argv.slice(2));
  const { mode, allowExisting } = flags;

  const srcEnv = getRequiredEnv(["SUPABASE_DATABASE_URL"]);
  const dstEnv = getRequiredEnv([
    "NEON_TARGET_DATABASE_URL",
    "DATABASE_URL_UNPOOLED",
    "DATABASE_URL",
  ]);

  assertSafeMigrationTarget({
    mode,
    sourceUrl: srcEnv.value,
    targetUrl: dstEnv.value,
    flags,
    env: process.env,
  });

  console.log(`Mode: ${mode}`);
  console.log(`Source host (${srcEnv.name}): ${getSafeHost(srcEnv.value)}`);
  console.log(`Target host (${dstEnv.name}): ${getSafeHost(dstEnv.value)}`);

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
    const validUserIds = new Set(snapshot.users.map((u) => u.id));
    const validSessionIds = new Set(
      snapshot.chatSessions.filter((s) => validUserIds.has(s.user_id)).map((s) => s.id),
    );
    const credentialUsers = snapshot.users.filter(
      (u) => typeof u.encrypted_password === "string" && u.encrypted_password.startsWith("$2"),
    );
    const googleIdentities = snapshot.identities.filter(
      (i) => i.provider === "google" && validUserIds.has(i.user_id),
    );
    const googleOnlyCount = snapshot.users.filter(
      (u) =>
        !(typeof u.encrypted_password === "string" && u.encrypted_password.startsWith("$2")) &&
        googleIdentities.some((g) => g.user_id === u.id),
    ).length;

    const sourceSummary = {
      users: snapshot.users.length,
      usersWithBcryptHash: credentialUsers.length,
      googleIdentities: googleIdentities.length,
      googleOnlyUsers: googleOnlyCount,
      profiles: snapshot.profiles.filter((p) => validUserIds.has(p.id)).length,
      userRoles: snapshot.userRoles.filter((r) => validUserIds.has(r.user_id)).length,
      chatSessions: validSessionIds.size,
      chatMessages: snapshot.chatMessages.filter(
        (m) => validUserIds.has(m.user_id) && validSessionIds.has(m.session_id),
      ).length,
      appointments: snapshot.appointments.filter((a) => validUserIds.has(a.user_id)).length,
      labResults: snapshot.labResults.filter((l) => validUserIds.has(l.user_id)).length,
      medicationLookups: snapshot.medicationLookups.filter((m) => validUserIds.has(m.user_id))
        .length,
      auditLog: snapshot.auditLog.length,
    };

    console.log("Source counts:", sourceSummary);

    if (mode === "dry-run") {
      const [targetBefore, emailConflicts] = await Promise.all([
        getTargetCounts(dstPool),
        detectEmailConflicts(dstPool, snapshot.users),
      ]);
      console.log("Target current counts (dry-run, no writes performed):", targetBefore);
      console.log(`Detected UUID/email conflicts: ${emailConflicts.length}`);
      if (emailConflicts.length > 0) {
        console.warn("Conflicting user IDs for identical emails:", emailConflicts);
      }
      return;
    }

    if (mode === "verify") {
      const targetCounts = await getTargetCounts(dstPool);
      const orphanRes = await dstPool.query(`
        SELECT
          (SELECT count(*)::int FROM "account" a LEFT JOIN "user" u ON u.id = a.user_id WHERE u.id IS NULL) AS orphan_accounts,
          (SELECT count(*)::int FROM "session" s LEFT JOIN "user" u ON u.id = s.user_id WHERE u.id IS NULL) AS orphan_auth_sessions,
          (SELECT count(*)::int FROM public.profiles p LEFT JOIN "user" u ON u.id = p.id WHERE u.id IS NULL) AS orphan_profiles,
          (SELECT count(*)::int FROM public.user_roles r LEFT JOIN "user" u ON u.id = r.user_id WHERE u.id IS NULL) AS orphan_roles,
          (SELECT count(*)::int FROM public.chat_sessions s LEFT JOIN "user" u ON u.id = s.user_id WHERE u.id IS NULL) AS orphan_sessions,
          (SELECT count(*)::int FROM public.chat_messages m LEFT JOIN public.chat_sessions s ON s.id = m.session_id WHERE s.id IS NULL) AS orphan_messages,
          (SELECT count(*)::int FROM public.chat_messages m LEFT JOIN "user" u ON u.id = m.user_id WHERE u.id IS NULL) AS orphan_message_users,
          (SELECT count(*)::int FROM public.appointments a LEFT JOIN "user" u ON u.id = a.user_id WHERE u.id IS NULL) AS orphan_appointments,
          (SELECT count(*)::int FROM public.lab_results l LEFT JOIN "user" u ON u.id = l.user_id WHERE u.id IS NULL) AS orphan_labs,
          (SELECT count(*)::int FROM public.medication_lookups m LEFT JOIN "user" u ON u.id = m.user_id WHERE u.id IS NULL) AS orphan_medications
      `);
      const orphans = orphanRes.rows[0] ?? {};
      const missingCounts = {};
      const pairs = [
        ["user", sourceSummary.users, targetCounts.user],
        [
          "credential_accounts",
          sourceSummary.usersWithBcryptHash,
          targetCounts.credential_accounts,
        ],
        ["google_accounts", sourceSummary.googleIdentities, targetCounts.google_accounts],
        ["profiles", sourceSummary.profiles, targetCounts.profiles],
        ["user_roles", sourceSummary.userRoles, targetCounts.user_roles],
        ["chat_sessions", sourceSummary.chatSessions, targetCounts.chat_sessions],
        ["chat_messages", sourceSummary.chatMessages, targetCounts.chat_messages],
        ["appointments", sourceSummary.appointments, targetCounts.appointments],
        ["lab_results", sourceSummary.labResults, targetCounts.lab_results],
        ["medication_lookups", sourceSummary.medicationLookups, targetCounts.medication_lookups],
        ["audit_log", sourceSummary.auditLog, targetCounts.audit_log],
      ];
      for (const [label, srcCount, dstCount] of pairs) {
        if (dstCount < srcCount) {
          missingCounts[label] = { expectedAtLeast: srcCount, actual: dstCount };
        }
      }

      console.log("Target counts:", targetCounts);
      console.log("Integrity checks:", orphans);
      const hasOrphans = Object.values(orphans).some((v) => Number(v) > 0);
      if (hasOrphans) {
        throw new Error("Verification failed: orphaned records detected in target database.");
      }
      if (Object.keys(missingCounts).length > 0) {
        throw new Error(
          `Verification failed: target counts lower than source counts: ${JSON.stringify(missingCounts)}`,
        );
      }
      return;
    }

    const conflicts = await detectEmailConflicts(dstPool, snapshot.users);
    if (conflicts.length > 0) {
      throw new Error(
        `Refusing migration: ${conflicts.length} email conflict(s) detected between existing target users and Supabase source UUIDs.`,
      );
    }

    // Execute mode inside an explicit transaction
    const client = await dstPool.connect();
    try {
      await client.query("BEGIN");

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
           ON CONFLICT DO NOTHING`,
          [r.id, r.user_id, r.role, r.created_at],
        );
      }

      for (const s of snapshot.chatSessions) {
        if (!validUserIds.has(s.user_id)) continue;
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
            serializeJsonb(m.structured, null),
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
            serializeJsonb(a.questions ?? [], "[]"),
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
            serializeJsonb(l.explanation, null),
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
          [m.id, m.user_id, m.medication, serializeJsonb(m.info, null), m.created_at],
        );
      }

      for (const log of snapshot.auditLog) {
        const uid = log.user_id && validUserIds.has(log.user_id) ? log.user_id : null;
        await client.query(
          `INSERT INTO public.audit_log (id, user_id, action, meta, created_at)
           VALUES ($1, $2, $3, $4::jsonb, $5)
           ON CONFLICT (id) DO NOTHING`,
          [log.id, uid, log.action, serializeJsonb(log.meta, null), log.created_at],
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

const isDirectExecution =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  run().catch((err) => {
    console.error("Migration failed:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
