import bcrypt from "bcryptjs";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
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
import { EmailDeliveryError, sendResetPasswordEmail, sendVerificationEmail } from "./email.server";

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

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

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
        await deliverAuthEmail(() =>
          sendVerificationEmail({
            to: user.email,
            name: user.name,
            url,
          }),
        );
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
      googleClientId && googleClientSecret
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
