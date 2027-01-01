import { createMiddleware } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { userRoles } from "@/db/schema";
import { auth } from "@/lib/auth";

export const requireAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const request = getRequest();
  if (!request?.headers) {
    throw new Error("Unauthorized: No request context available.");
  }

  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (!session?.user?.id) {
    throw new Error("Unauthorized: Please sign in to continue.");
  }

  return next({
    context: {
      userId: session.user.id,
      userEmail: session.user.email ?? null,
      user: session.user,
      session: session.session,
    },
  });
});

export const requireAdmin = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const request = getRequest();
  if (!request?.headers) {
    throw new Error("Unauthorized: No request context available.");
  }

  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (!session?.user?.id) {
    throw new Error("Unauthorized: Please sign in to continue.");
  }

  const adminRows = await db
    .select({ role: userRoles.role })
    .from(userRoles)
    .where(and(eq(userRoles.userId, session.user.id), eq(userRoles.role, "admin")))
    .limit(1);

  if (adminRows.length === 0) {
    throw new Error("Forbidden: Admin privileges are required to access this resource.");
  }

  return next({
    context: {
      userId: session.user.id,
      userEmail: session.user.email ?? null,
      user: session.user,
      session: session.session,
      isAdmin: true as const,
    },
  });
});
