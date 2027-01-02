import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, userRoles, type AppRole, type JsonValue } from "@/db/schema";
import { auth, getGoogleOAuthStatus } from "@/lib/auth";
import { requireAdmin, requireAuth } from "@/lib/auth-middleware";
import {
  getEmailDeliveryProvider,
  isEmailConfigured,
  isEmailSandboxSender,
} from "@/lib/email.server";

export const getAuthCapabilities = createServerFn({ method: "GET" }).handler(async () => {
  const googleOAuthStatus = getGoogleOAuthStatus();
  return {
    googleOAuthEnabled: googleOAuthStatus.configured,
    googleOAuthStatus,
    emailConfigured: isEmailConfigured(),
    emailProvider: getEmailDeliveryProvider(),
    emailSandboxOnly: isEmailSandboxSender(),
  };
});

export const getCurrentSession = createServerFn({ method: "GET" }).handler(async () => {
  const request = getRequest();
  if (!request?.headers) {
    return { user: null, session: null };
  }
  const result = await auth.api.getSession({ headers: request.headers });
  return {
    user: result?.user ?? null,
    session: result?.session ?? null,
  };
});

export const getMyRoles = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const rows = await db
      .select({ role: userRoles.role })
      .from(userRoles)
      .where(eq(userRoles.userId, context.userId));

    const roles: AppRole[] = rows.map((r) => r.role);
    return {
      roles,
      isAdmin: roles.includes("admin"),
    };
  });

export type AuditLogEntry = {
  id: string;
  action: string;
  meta: JsonValue | null;
  created_at: string;
  user_id: string | null;
};

export const listAuditLogs = createServerFn({ method: "GET" })
  .middleware([requireAdmin])
  .handler(async () => {
    const rows = await db
      .select({
        id: auditLog.id,
        action: auditLog.action,
        meta: auditLog.meta,
        createdAt: auditLog.createdAt,
        userId: auditLog.userId,
      })
      .from(auditLog)
      .orderBy(desc(auditLog.createdAt))
      .limit(100);

    return rows.map((r): AuditLogEntry => ({
      id: r.id,
      action: r.action,
      meta: r.meta,
      created_at: r.createdAt.toISOString(),
      user_id: r.userId,
    }));
  });
