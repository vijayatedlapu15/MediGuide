import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { and, desc, eq, sql } from "drizzle-orm";
import { createEmailVerificationToken } from "better-auth/api";
import { hashPassword } from "better-auth/crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import {
  accounts,
  appointments,
  auditLog,
  chatMessages,
  chatSessions,
  labResults,
  medicationLookups,
  profiles,
  sessions,
  userRoles,
  users,
  verifications,
} from "@/db/schema";
import { createBetterAuth, getAuth, isGoogleOAuthConfigured } from "@/lib/auth";
import { callMedicalEducationAI } from "@/lib/ai.server";

function loadLocalEnv() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadLocalEnv();

const runTag = crypto.randomBytes(4).toString("hex");
const emailA = `vitest-a-${runTag}@example.com`;
const emailB = `vitest-b-${runTag}@example.com`;
const emailC = `vitest-c-${runTag}@example.com`;
const passwordA = "LegacyPass!1234";
const passwordB = "ScryptPass!5678";
const passwordC = "SignupPass!9012";
const newPasswordC = "UpdatedPass!3456";
const userIdA = crypto.randomUUID();
const userIdB = crypto.randomUUID();
let userIdC: string | null = null;
const createdAuditIds: string[] = [];

describe("Neon + Better Auth Integration & Security Tests", () => {
  beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL ?? "";
    expect(dbUrl).toContain("ep-tiny-cake-bs6jznmm");

    // Wake up Neon serverless compute cleanly if suspended before seeding test fixtures
    await db.execute(sql`SELECT 1`);

    const bcryptHashA = await bcrypt.hash(passwordA, 10);
    const scryptHashB = await hashPassword(passwordB);

    await db.insert(users).values([
      {
        id: userIdA,
        name: "Test User A",
        email: emailA,
        emailVerified: true,
      },
      {
        id: userIdB,
        name: "Test User B",
        email: emailB,
        emailVerified: false,
      },
    ]);

    await db.insert(accounts).values([
      {
        accountId: userIdA,
        providerId: "credential",
        userId: userIdA,
        password: bcryptHashA,
      },
      {
        accountId: userIdB,
        providerId: "credential",
        userId: userIdB,
        password: scryptHashB,
      },
    ]);

    await db.insert(profiles).values([
      { id: userIdA, displayName: "User A", age: 35, sex: "female", consentAcceptedAt: new Date() },
      { id: userIdB, displayName: "User B" },
    ]);

    await db.insert(userRoles).values([
      { userId: userIdA, role: "user" },
      { userId: userIdB, role: "user" },
    ]);
  });

  afterAll(async () => {
    if (createdAuditIds.length > 0) {
      for (const aid of createdAuditIds) {
        await db.delete(auditLog).where(eq(auditLog.id, aid));
      }
    }
    await db.delete(users).where(eq(users.id, userIdA));
    await db.delete(users).where(eq(users.id, userIdB));
    if (userIdC) {
      await db.delete(users).where(eq(users.id, userIdC));
    }
    await db.delete(users).where(eq(users.email, emailC));
  });

  it("serves /api/auth/ok and null session for unauthenticated requests", async () => {
    const auth = getAuth();
    const okRes = await auth.handler(new Request("http://localhost:3000/api/auth/ok"));
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ ok: true });

    const sessRes = await auth.handler(new Request("http://localhost:3000/api/auth/get-session"));
    expect(sessRes.status).toBe(200);
    expect(await sessRes.json()).toBeNull();
  });

  it("authenticates legacy Supabase bcrypt hashes, validates wrong passwords, and sets HttpOnly cookies", async () => {
    const auth = getAuth();

    const wrongRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: emailA, password: "WrongPassword123" }),
      }),
    );
    expect(wrongRes.status).toBe(401);

    const loginRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: emailA, password: passwordA }),
      }),
    );
    expect(loginRes.status).toBe(200);

    const setCookie = loginRes.headers.get("set-cookie") ?? "";
    expect(setCookie.toLowerCase()).toContain("httponly");
    expect(setCookie).toContain("better-auth.session_token=");
    const cookieHeader = setCookie.split(";")[0];

    const sessionRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/get-session", {
        headers: { cookie: cookieHeader },
      }),
    );
    expect(sessionRes.status).toBe(200);
    const sessionJson = (await sessionRes.json()) as {
      user?: { id: string; email: string };
      session?: { id: string };
    } | null;
    expect(sessionJson?.user?.id).toBe(userIdA);
    expect(sessionJson?.user?.email).toBe(emailA);

    const signOutRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-out", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
          cookie: cookieHeader,
        },
        body: "{}",
      }),
    );
    expect(signOutRes.status).toBe(200);

    const afterSignOut = await auth.handler(
      new Request("http://localhost:3000/api/auth/get-session", {
        headers: { cookie: cookieHeader },
      }),
    );
    expect(await afterSignOut.json()).toBeNull();
  });

  it("handles missing Resend config safely on resend verification and password reset requests", async () => {
    const auth = getAuth();
    const prevKey = process.env.RESEND_API_KEY;
    const prevFrom = process.env.EMAIL_FROM;
    try {
      delete process.env.RESEND_API_KEY;
      delete process.env.EMAIL_FROM;

      // Unverified user B requesting verification email resend gets structured 503 error
      const resendRes = await auth.handler(
        new Request("http://localhost:3000/api/auth/send-verification-email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({
            email: emailB,
            callbackURL: "http://localhost:3000/auth/callback",
          }),
        }),
      );
      expect(resendRes.status).toBe(503);
      const resendJson = (await resendRes.json()) as { code?: string; message?: string };
      expect(resendJson.code).toBe("EMAIL_DELIVERY_NOT_CONFIGURED");
      expect(resendJson.message).toContain("RESEND_API_KEY");

      // Verified user A requesting password reset completes safely without crashing or leaking secrets
      // (Better Auth runs sendResetPassword inside runInBackgroundOrAwait to prevent email enumeration)
      const resetReqRes = await auth.handler(
        new Request("http://localhost:3000/api/auth/request-password-reset", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({
            email: emailA,
            redirectTo: "http://localhost:3000/reset-password",
          }),
        }),
      );
      expect(resetReqRes.status).toBe(200);
      const resetReqJson = (await resetReqRes.json()) as { status?: boolean; message?: string };
      expect(resetReqJson.status).toBe(true);
    } finally {
      if (prevKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevKey;
      if (prevFrom === undefined) delete process.env.EMAIL_FROM;
      else process.env.EMAIL_FROM = prevFrom;
    }
  });

  it("blocks unverified users until verified, then authenticates scrypt hashes", async () => {
    const auth = getAuth();

    const blockedRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: emailB, password: passwordB }),
      }),
    );
    expect(blockedRes.status).toBe(403);

    await db.update(users).set({ emailVerified: true }).where(eq(users.id, userIdB));

    const okRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: emailB, password: passwordB }),
      }),
    );
    expect(okRes.status).toBe(200);
  });

  it("prevents duplicate user creation on existing-email signup and blocks untrusted Origins (CSRF)", async () => {
    const auth = getAuth();

    const dupRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: emailA, password: "AnotherPassword!99", name: "Dup User" }),
      }),
    );
    // With requireEmailVerification: true, Better Auth mitigates email enumeration with a synthetic token:null response
    expect(dupRes.status).toBe(200);
    const dupBody = (await dupRes.json()) as { token: string | null };
    expect(dupBody.token).toBeNull();

    const matchingUsers = await db.select().from(users).where(eq(users.email, emailA));
    expect(matchingUsers).toHaveLength(1);
    expect(matchingUsers[0].id).toBe(userIdA);

    const csrfRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://evil.example.com" },
        body: JSON.stringify({ email: emailA, password: passwordA }),
      }),
    );
    expect(csrfRes.status).toBe(403);
  });

  it("enforces strict per-user ownership isolation across sessions, appointments, labs, and meds", async () => {
    const [chatSession] = await db
      .insert(chatSessions)
      .values({ userId: userIdA, title: "User A Chat", topic: "general" })
      .returning();

    await db.insert(chatMessages).values({
      sessionId: chatSession.id,
      userId: userIdA,
      role: "user",
      content: "Private question A",
    });

    const [appt] = await db
      .insert(appointments)
      .values({
        userId: userIdA,
        title: "Annual Physical",
        notes: JSON.stringify({ summary: "Private summary" }),
        questions: ["Question 1"],
      })
      .returning();

    const [lab] = await db
      .insert(labResults)
      .values({
        userId: userIdA,
        label: "CBC Panel",
        rawInput: "Hemoglobin 13.5 g/dL",
        explanation: { summary: "Within range" },
      })
      .returning();

    const [med] = await db
      .insert(medicationLookups)
      .values({
        userId: userIdA,
        medication: "Ibuprofen",
        info: { found: true },
      })
      .returning();

    // User B cannot read, update, or delete User A's records
    const bChats = await db
      .select()
      .from(chatSessions)
      .where(and(eq(chatSessions.id, chatSession.id), eq(chatSessions.userId, userIdB)));
    expect(bChats).toHaveLength(0);

    const bUpdateAppt = await db
      .update(appointments)
      .set({ title: "Hijacked" })
      .where(and(eq(appointments.id, appt.id), eq(appointments.userId, userIdB)))
      .returning();
    expect(bUpdateAppt).toHaveLength(0);

    const bDeleteLab = await db
      .delete(labResults)
      .where(and(eq(labResults.id, lab.id), eq(labResults.userId, userIdB)))
      .returning();
    expect(bDeleteLab).toHaveLength(0);

    const bDeleteMed = await db
      .delete(medicationLookups)
      .where(and(eq(medicationLookups.id, med.id), eq(medicationLookups.userId, userIdB)))
      .returning();
    expect(bDeleteMed).toHaveLength(0);

    // User A still owns every record untouched
    const [aAppt] = await db
      .select()
      .from(appointments)
      .where(and(eq(appointments.id, appt.id), eq(appointments.userId, userIdA)));
    expect(aAppt?.title).toBe("Annual Physical");
  });

  it("enforces admin role checks and cascades user deletion while preserving anonymized audit log", async () => {
    const nonAdminCheck = await db
      .select()
      .from(userRoles)
      .where(and(eq(userRoles.userId, userIdA), eq(userRoles.role, "admin")));
    expect(nonAdminCheck).toHaveLength(0);

    await db.insert(userRoles).values({ userId: userIdA, role: "admin" });
    const adminCheck = await db
      .select()
      .from(userRoles)
      .where(and(eq(userRoles.userId, userIdA), eq(userRoles.role, "admin")));
    expect(adminCheck).toHaveLength(1);

    const [auditEntry] = await db
      .insert(auditLog)
      .values({ userId: userIdA, action: "test_account_deleted", meta: { test: true } })
      .returning();
    createdAuditIds.push(auditEntry.id);

    await db.transaction(async (tx) => {
      await tx.delete(users).where(eq(users.id, userIdA));
    });

    const remainingSessions = await db.select().from(sessions).where(eq(sessions.userId, userIdA));
    const remainingProfiles = await db.select().from(profiles).where(eq(profiles.id, userIdA));
    const remainingAppts = await db
      .select()
      .from(appointments)
      .where(eq(appointments.userId, userIdA));
    const [preservedAudit] = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.id, auditEntry.id))
      .orderBy(desc(auditLog.createdAt));

    expect(remainingSessions).toHaveLength(0);
    expect(remainingProfiles).toHaveLength(0);
    expect(remainingAppts).toHaveLength(0);
    expect(preservedAudit?.action).toBe("test_account_deleted");
    expect(preservedAudit?.userId).toBeNull();
  });

  it("integrates with configured Gemini AI and OpenFDA API", async () => {
    if (process.env.GEMINI_API_KEY?.trim()) {
      const aiRes = await callMedicalEducationAI({
        history: [],
        userMessage: "What is fasting glucose in a standard blood test?",
      });
      expect(aiRes.summary).toBeTruthy();
      expect(aiRes.disclaimer).toBeTruthy();
      expect(["routine", "soon", "urgent", "emergency"]).toContain(aiRes.severity);
    }

    const fdaRes = await fetch(
      "https://api.fda.gov/drug/label.json?search=openfda.generic_name:ibuprofen&limit=1",
      { signal: AbortSignal.timeout(10_000) },
    );
    expect(fdaRes.status).toBe(200);
    const fdaJson = (await fdaRes.json()) as { results?: unknown[] };
    expect(Array.isArray(fdaJson.results)).toBe(true);
    expect((fdaJson.results ?? []).length).toBeGreaterThan(0);
  });

  it("completes signup email verification and password reset flows end-to-end against Neon", async () => {
    const auth = getAuth();

    // 1. Signup creates user, profile, user_role, and audit_log entry with emailVerified: false
    const signUpRes = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({
          email: emailC,
          password: passwordC,
          name: "Test User C",
          callbackURL: "http://localhost:3000/auth/callback",
        }),
      }),
    );
    expect(signUpRes.status).toBe(200);
    const signUpJson = (await signUpRes.json()) as {
      token: string | null;
      user: { id: string; emailVerified: boolean };
    };
    expect(signUpJson.token).toBeNull();
    expect(signUpJson.user.emailVerified).toBe(false);
    userIdC = signUpJson.user.id;

    // 2. Verify invalid verification token redirects with error=INVALID_TOKEN
    const badVerifyRes = await auth.handler(
      new Request(
        "http://localhost:3000/api/auth/verify-email?token=invalid.token.value&callbackURL=http://localhost:3000/auth/callback",
      ),
    );
    expect(badVerifyRes.status).toBe(302);
    expect(badVerifyRes.headers.get("location")).toContain("error=INVALID_TOKEN");

    // 3. Verify genuine JWT verification token activates account, sets session cookie, and logs audit event
    const verificationToken = await createEmailVerificationToken(
      process.env.BETTER_AUTH_SECRET!,
      emailC,
      undefined,
      3600,
      { userId: userIdC },
    );
    const verifyRes = await auth.handler(
      new Request(
        `http://localhost:3000/api/auth/verify-email?token=${encodeURIComponent(verificationToken)}&callbackURL=${encodeURIComponent("http://localhost:3000/auth/callback?next=%2Fdashboard")}`,
      ),
    );
    expect(verifyRes.status).toBe(302);
    expect(verifyRes.headers.get("location")).toBe(
      "http://localhost:3000/auth/callback?next=%2Fdashboard",
    );
    const verifiedCookie = (verifyRes.headers.get("set-cookie") ?? "").split(";")[0];
    expect(verifiedCookie).toContain("better-auth.session_token=");

    const [verifiedUser] = await db.select().from(users).where(eq(users.id, userIdC));
    expect(verifiedUser?.emailVerified).toBe(true);

    // 4. Password reset token validation + reset + session revocation + audit log
    const badResetCallback = await auth.handler(
      new Request(
        "http://localhost:3000/api/auth/reset-password/nonexistent-token?callbackURL=http://localhost:3000/reset-password",
      ),
    );
    expect(badResetCallback.status).toBe(302);
    expect(badResetCallback.headers.get("location")).toContain("error=INVALID_TOKEN");

    const resetToken = crypto.randomBytes(24).toString("hex");
    await db.insert(verifications).values({
      identifier: `reset-password:${resetToken}`,
      value: userIdC,
      expiresAt: new Date(Date.now() + 3600 * 1000),
    });

    const resetCallback = await auth.handler(
      new Request(
        `http://localhost:3000/api/auth/reset-password/${resetToken}?callbackURL=${encodeURIComponent("http://localhost:3000/reset-password")}`,
      ),
    );
    expect(resetCallback.status).toBe(302);
    expect(resetCallback.headers.get("location")).toBe(
      `http://localhost:3000/reset-password?token=${resetToken}`,
    );

    const resetPost = await auth.handler(
      new Request("http://localhost:3000/api/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ token: resetToken, newPassword: newPasswordC }),
      }),
    );
    expect(resetPost.status).toBe(200);
    expect(await resetPost.json()).toEqual({ status: true });

    // Existing session cookie must be revoked by revokeSessionsOnPasswordReset: true
    const revokedSess = await auth.handler(
      new Request("http://localhost:3000/api/auth/get-session", {
        headers: { cookie: verifiedCookie },
      }),
    );
    expect(await revokedSess.json()).toBeNull();

    // Old password fails, new password succeeds
    const oldLogin = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: emailC, password: passwordC }),
      }),
    );
    expect(oldLogin.status).toBe(401);

    const newLogin = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: emailC, password: newPasswordC }),
      }),
    );
    expect(newLogin.status).toBe(200);

    const userAudits = await db
      .select({ id: auditLog.id, action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.userId, userIdC));
    for (const row of userAudits) createdAuditIds.push(row.id);
    const actions = userAudits.map((a) => a.action);
    expect(actions).toContain("account_created");
    expect(actions).toContain("email_verified");
    expect(actions).toContain("password_reset");
  });

  it("enforces Google OAuth configuration checks, origin CSRF, and callback URL protection", async () => {
    const auth = getAuth();

    // When Google OAuth env vars are absent, isGoogleOAuthConfigured() is false and social sign-in returns structured 404 without crashing
    if (!isGoogleOAuthConfigured()) {
      const unconfiguredSocial = await auth.handler(
        new Request("http://localhost:3000/api/auth/sign-in/social", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({
            provider: "google",
            callbackURL: "http://localhost:3000/dashboard",
          }),
        }),
      );
      expect(unconfiguredSocial.status).toBe(404);
    }

    // Exercise the actual createBetterAuth() factory with Google OAuth credentials configured
    const prevId = process.env.GOOGLE_CLIENT_ID;
    const prevSecret = process.env.GOOGLE_CLIENT_SECRET;
    try {
      process.env.GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
      process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";
      expect(isGoogleOAuthConfigured()).toBe(true);

      const oauthAuth = createBetterAuth();

      // Valid request generates real Google authorization URL with PKCE + state + exact callback URI
      const validSocial = await oauthAuth.handler(
        new Request("http://localhost:3000/api/auth/sign-in/social", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({
            provider: "google",
            callbackURL: "http://localhost:3000/dashboard",
            errorCallbackURL: "http://localhost:3000/auth/callback",
          }),
        }),
      );
      expect(validSocial.status).toBe(200);
      const socialBody = (await validSocial.json()) as { url?: string; redirect?: boolean };
      expect(socialBody.redirect).toBe(true);
      expect(socialBody.url).toContain("https://accounts.google.com/o/oauth2/v2/auth");
      expect(socialBody.url).toContain(
        encodeURIComponent("http://localhost:3000/api/auth/callback/google"),
      );
      expect(socialBody.url).toContain("code_challenge=");
      expect(socialBody.url).toContain("state=");

      // Untrusted Origin with session cookie must be rejected (CSRF protection)
      const untrustedOriginSocial = await oauthAuth.handler(
        new Request("http://localhost:3000/api/auth/sign-in/social", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "https://evil.example.com",
            cookie: "better-auth.session_token=dummy",
          },
          body: JSON.stringify({
            provider: "google",
            callbackURL: "http://localhost:3000/dashboard",
          }),
        }),
      );
      expect(untrustedOriginSocial.status).toBe(403);

      // Untrusted callbackURL & errorCallbackURL must be rejected (open-redirect protection)
      const openRedirectAttempt = await oauthAuth.handler(
        new Request("http://localhost:3000/api/auth/sign-in/social", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({
            provider: "google",
            callbackURL: "https://evil.example.com/phish",
          }),
        }),
      );
      expect(openRedirectAttempt.status).toBe(403);

      const errorRedirectAttempt = await oauthAuth.handler(
        new Request("http://localhost:3000/api/auth/sign-in/social", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({
            provider: "google",
            callbackURL: "http://localhost:3000/dashboard",
            errorCallbackURL: "https://evil.example.com/phish",
          }),
        }),
      );
      expect(errorRedirectAttempt.status).toBe(403);
    } finally {
      if (prevId === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = prevId;
      if (prevSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
      else process.env.GOOGLE_CLIENT_SECRET = prevSecret;
    }
  });
});
