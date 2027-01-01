import bcrypt from "bcryptjs";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { db } from "@/db";
import { accounts, profiles, sessions, userRoles, users, verifications } from "@/db/schema";
import { sendResetPasswordEmail, sendVerificationEmail } from "./email.server";

function getBaseUrl(): string {
  const configured = process.env.BETTER_AUTH_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");

  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) return `https://${vercelUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;

  return "http://localhost:3000";
}

function getTrustedOrigins(): string[] {
  const candidates = [
    "http://localhost:3000",
    process.env.BETTER_AUTH_URL?.trim(),
    process.env.VITE_APP_URL?.trim(),
    process.env.VERCEL_URL?.trim()
      ? `https://${process.env.VERCEL_URL.trim()
          .replace(/^https?:\/\//, "")
          .replace(/\/+$/, "")}`
      : undefined,
  ];
  return [
    ...new Set(candidates.filter((v): v is string => Boolean(v)).map((v) => v.replace(/\/+$/, ""))),
  ];
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

function createBetterAuth() {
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
      useSecureCookies: process.env.NODE_ENV === "production",
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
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
        await sendResetPasswordEmail({
          to: user.email,
          name: user.name,
          url,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendVerificationEmail({
          to: user.email,
          name: user.name,
          url,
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
