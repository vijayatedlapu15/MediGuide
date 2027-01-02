import bcrypt from "bcryptjs";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { db } from "@/db";
import {
  accounts,
  auditLog,
  profiles,
  sessions,
  userRoles,
  users,
  verifications,
} from "@/db/schema";
import {
  EmailDeliveryError,
  getEmailDeliveryProvider,
  isEmailSandboxSender,
  sendResetPasswordEmail,
  sendVerificationEmail,
} from "./email.server";

// Transient per-signup delivery outcome tracking (60s TTL, consumed immediately in hooks.after)
const recentSignupEmailOutcomes = new Map<
  string,
  { status: "sent" | "failed"; error?: string; at: number }
>();

function pruneExpiredSignupOutcomes() {
  const cutoff = Date.now() - 60_000;
  for (const [k, v] of recentSignupEmailOutcomes) {
    if (v.at < cutoff) recentSignupEmailOutcomes.delete(k);
  }
}

function normalizeOrigin(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return withScheme.replace(/\/+$/, "");
}

function getBaseUrl(): string {
  const configured = process.env.BETTER_AUTH_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");

  const prodVercel = normalizeOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  if (prodVercel) return prodVercel;

  const vercelUrl = normalizeOrigin(process.env.VERCEL_URL);
  if (vercelUrl) return vercelUrl;

  return "http://localhost:3000";
}

function getTrustedOrigins(): string[] {
  const candidates = [
    "http://localhost:3000",
    ...(process.env.NODE_ENV !== "production" ? ["http://127.0.0.1:3000"] : []),
    process.env.BETTER_AUTH_URL?.trim(),
    process.env.VITE_BETTER_AUTH_URL?.trim(),
    process.env.VITE_APP_URL?.trim(),
    normalizeOrigin(process.env.VERCEL_URL),
    normalizeOrigin(process.env.VERCEL_BRANCH_URL),
    normalizeOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL),
  ];
  return [
    ...new Set(candidates.filter((v): v is string => Boolean(v)).map((v) => v.replace(/\/+$/, ""))),
  ];
}

export type GoogleOAuthMissingKey = "GOOGLE_CLIENT_ID" | "GOOGLE_CLIENT_SECRET";

export interface GoogleOAuthStatus {
  configured: boolean;
  missing: GoogleOAuthMissingKey[];
  redirectUri: string;
  reason: string | null;
}

export function getGoogleOAuthCallbackUrl(): string {
  return `${getBaseUrl()}/api/auth/callback/google`;
}

export function getGoogleOAuthStatus(): GoogleOAuthStatus {
  const missing: GoogleOAuthMissingKey[] = [];
  if (!process.env.GOOGLE_CLIENT_ID?.trim()) {
    missing.push("GOOGLE_CLIENT_ID");
  }
  if (!process.env.GOOGLE_CLIENT_SECRET?.trim()) {
    missing.push("GOOGLE_CLIENT_SECRET");
  }
  const configured = missing.length === 0;
  const redirectUri = getGoogleOAuthCallbackUrl();
  const reason = configured
    ? null
    : missing.length === 1
      ? `Google OAuth is partially configured: missing ${missing[0]}.`
      : "Google OAuth is not configured: missing GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.";

  return {
    configured,
    missing,
    redirectUri,
    reason,
  };
}

export function isGoogleOAuthConfigured(): boolean {
  return getGoogleOAuthStatus().configured;
}

let lastLoggedGoogleOAuthReason: string | null = null;

async function deliverAuthEmail(sendFn: () => Promise<void>): Promise<void> {
  try {
    await sendFn();
  } catch (err) {
    if (err instanceof EmailDeliveryError) {
      throw APIError.fromStatus("SERVICE_UNAVAILABLE", {
        message: err.message,
        code: err.code,
      });
    }
    throw err;
  }
}

export function createBetterAuth() {
  const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const googleStatus = getGoogleOAuthStatus();

  if (!googleStatus.configured && googleStatus.reason !== lastLoggedGoogleOAuthReason) {
    lastLoggedGoogleOAuthReason = googleStatus.reason;
    if (googleStatus.missing.length === 1) {
      console.warn(
        `[Auth] ${googleStatus.reason} Google Sign-In remains disabled until both credentials are set.`,
      );
    } else {
      console.info(`[Auth] ${googleStatus.reason} Email/password authentication remains active.`);
    }
  } else if (googleStatus.configured) {
    lastLoggedGoogleOAuthReason = null;
  }

  return betterAuth({
    appName: "MediGuide AI",
    baseURL: getBaseUrl(),
    secret: process.env.BETTER_AUTH_SECRET?.trim(),
    trustedOrigins: getTrustedOrigins(),
    database: drizzleAdapter(db, {
      provider: "pg",
      transaction: true,
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
      },
    }),
    advanced: {
      database: {
        generateId: "uuid",
      },
      useSecureCookies: process.env.VERCEL === "1" || getBaseUrl().startsWith("https://"),
      disableOriginCheck: false,
      disableCSRFCheck: false,
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 3600,
      revokeSessionsOnPasswordReset: true,
      password: {
        // Use Better Auth's default scrypt hasher for all new passwords/resets
        hash: (password) => hashPassword(password),
        // Support both legacy Supabase bcrypt ($2a$/$2b$/$2y$) hashes and Better Auth scrypt hashes
        verify: async ({ hash, password }) => {
          if (hash.startsWith("$2")) {
            return bcrypt.compare(password, hash);
          }
          return verifyPassword({ hash, password });
        },
      },
      sendResetPassword: async ({ user, url }) => {
        await deliverAuthEmail(() =>
          sendResetPasswordEmail({
            to: user.email,
            name: user.name,
            url,
          }),
        );
      },
      onPasswordReset: async ({ user }) => {
        await db.insert(auditLog).values({
          userId: user.id,
          action: "password_reset",
          meta: { source: "better_auth" },
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 3600,
      sendVerificationEmail: async ({ user, url }) => {
        const recipient = user.email?.trim().toLowerCase();
        if (!recipient) {
          throw APIError.fromStatus("BAD_REQUEST", {
            message: "Missing recipient email address for verification email.",
          });
        }
        recentSignupEmailOutcomes.delete(recipient);
        try {
          await deliverAuthEmail(() =>
            sendVerificationEmail({
              to: recipient,
              name: user.name,
              url,
            }),
          );
          pruneExpiredSignupOutcomes();
          recentSignupEmailOutcomes.set(recipient, { status: "sent", at: Date.now() });
          console.info("[Auth] Verification email confirmed", {
            userId: user.id,
            provider: getEmailDeliveryProvider(),
          });
        } catch (err) {
          pruneExpiredSignupOutcomes();
          const msg =
            err instanceof Error
              ? err.message
              : "Verification email could not be delivered right now.";
          recentSignupEmailOutcomes.set(recipient, {
            status: "failed",
            error: msg,
            at: Date.now(),
          });
          console.error("[Auth] Verification email delivery failed", {
            userId: user.id,
            provider: getEmailDeliveryProvider(),
            message: msg,
          });
          try {
            await db.insert(auditLog).values({
              userId: user.id,
              action: "verification_email_failed",
              meta: {
                source: "better_auth",
                sandboxSender: isEmailSandboxSender(),
              },
            });
          } catch {
            // Never mask delivery error with secondary audit insert error
          }
          throw err;
        }
      },
      afterEmailVerification: async (user) => {
        await db.insert(auditLog).values({
          userId: user.id,
          action: "email_verified",
          meta: { source: "better_auth" },
        });
      },
    },
    socialProviders:
      googleStatus.configured && googleClientId && googleClientSecret
        ? {
            google: {
              clientId: googleClientId,
              clientSecret: googleClientSecret,
            },
          }
        : {},
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: ["google"],
        requireLocalEmailVerified: true,
        allowDifferentEmails: false,
      },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            const displayName = user.name?.trim() || user.email.split("@")[0] || null;
            await db
              .insert(profiles)
              .values({
                id: user.id,
                displayName,
              })
              .onConflictDoNothing();

            await db
              .insert(userRoles)
              .values({
                userId: user.id,
                role: "user",
              })
              .onConflictDoNothing();

            await db.insert(auditLog).values({
              userId: user.id,
              action: "account_created",
              meta: { source: "better_auth" },
            });
          },
        },
      },
    },
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-up/email") return;
        const email =
          ctx.body && typeof ctx.body === "object" && "email" in ctx.body
            ? String((ctx.body as { email?: unknown }).email ?? "")
                .trim()
                .toLowerCase()
            : "";
        if (!email) return;
        const outcome = recentSignupEmailOutcomes.get(email);
        recentSignupEmailOutcomes.delete(email);
        if (outcome?.status === "sent") {
          ctx.setHeader("x-mediguide-verification-email", "sent");
        } else if (outcome?.status === "failed") {
          ctx.setHeader("x-mediguide-verification-email", "failed");
          ctx.setHeader(
            "x-mediguide-verification-error",
            encodeURIComponent(outcome.error ?? "Verification email could not be delivered."),
          );
        } else {
          ctx.setHeader("x-mediguide-verification-email", "skipped");
          console.info(
            "[Auth] Signup completed without dispatching a new verification email (likely duplicate registration for existing account)",
          );
        }
      }),
    },
    plugins: [
      // Must remain the last plugin so TanStack Start commits response cookies cleanly
      tanstackStartCookies(),
    ],
  });
}

type BetterAuthInstance = ReturnType<typeof createBetterAuth>;

let _auth: BetterAuthInstance | undefined;

export function getAuth(): BetterAuthInstance {
  if (!_auth) {
    _auth = createBetterAuth();
  }
  return _auth;
}

export const auth = new Proxy({} as BetterAuthInstance, {
  get(_, prop, receiver) {
    return Reflect.get(getAuth(), prop, receiver);
  },
});
