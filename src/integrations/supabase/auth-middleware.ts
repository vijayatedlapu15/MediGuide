import { createMiddleware } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

function createSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );

    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }

    if (
      isNewSupabaseApiKey(supabaseKey) &&
      headers.get("Authorization") === `Bearer ${supabaseKey}`
    ) {
      headers.delete("Authorization");
    }

    headers.set("apikey", supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

function safeParseHost(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).host;
  } catch {
    return null;
  }
}

function hasWhitespaceOrQuotes(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.length !== value.length ||
    trimmed.startsWith('"') ||
    trimmed.endsWith('"') ||
    trimmed.startsWith("'") ||
    trimmed.endsWith("'")
  );
}

function classifySupabaseKey(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("sb_publishable_")) return "sb_publishable";
  if (trimmed.startsWith("sb_secret_")) return "sb_secret";
  if (trimmed.split(".").length === 3) return "legacy_jwt";
  return "unknown";
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const parsed: unknown = JSON.parse(json);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function getSafeTokenDiagnostics(token: string, configuredHost: string | null) {
  const parts = token.split(".");
  const header = parts[0] ? decodeBase64UrlJson(parts[0]) : null;
  const payload = parts[1] ? decodeBase64UrlJson(parts[1]) : null;
  const issHost = typeof payload?.iss === "string" ? safeParseHost(payload.iss) : null;
  const exp = typeof payload?.exp === "number" ? payload.exp : null;
  const nowSec = Math.floor(Date.now() / 1000);

  return {
    segmentCount: parts.length,
    alg: typeof header?.alg === "string" ? header.alg : null,
    hasKid: typeof header?.kid === "string" && header.kid.length > 0,
    issHost,
    issMatchesConfiguredHost:
      issHost !== null && configuredHost !== null ? issHost === configuredHost : null,
    aud: typeof payload?.aud === "string" ? payload.aud : null,
    role: typeof payload?.role === "string" ? payload.role : null,
    isExpiredByClock: exp !== null ? exp <= nowSec : null,
    expDeltaSeconds: exp !== null ? exp - nowSec : null,
  };
}

function getSafeAuthErrorDetails(error: unknown) {
  if (!error || typeof error !== "object") {
    return {
      name: null,
      status: null,
      code: null,
      message: null,
      causeCode: null,
      causeMessage: null,
    };
  }
  const err = error as {
    name?: unknown;
    status?: unknown;
    code?: unknown;
    message?: unknown;
    cause?: unknown;
  };
  const cause =
    err.cause && typeof err.cause === "object"
      ? (err.cause as { code?: unknown; message?: unknown })
      : null;

  return {
    name: typeof err.name === "string" ? err.name : null,
    status: typeof err.status === "number" ? err.status : null,
    code: typeof err.code === "string" ? err.code : null,
    message: typeof err.message === "string" ? err.message : null,
    causeCode: typeof cause?.code === "string" ? cause.code : null,
    causeMessage: typeof cause?.message === "string" ? cause.message : null,
  };
}

export const requireSupabaseAuth = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const SUPABASE_PUBLISHABLE_KEY =
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_ANON_KEY;

    if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
      const missing = [
        ...(!SUPABASE_URL ? ["SUPABASE_URL"] : []),
        ...(!SUPABASE_PUBLISHABLE_KEY ? ["SUPABASE_PUBLISHABLE_KEY"] : []),
      ];
      const message = `Missing Supabase environment variable(s): ${missing.join(", ")}. Configure your .env file.`;
      console.error(`[Supabase] ${message}`);
      throw new Error(message);
    }

    const request = getRequest();

    if (!request?.headers) {
      console.error("[SupabaseAuth] Missing request headers in server function context");
      throw new Error("Unauthorized: No request headers available");
    }

    const authHeader = request.headers.get("authorization");
    if (!authHeader) {
      console.error("[SupabaseAuth] Missing Authorization header");
      throw new Error("Unauthorized: Please sign in to continue");
    }

    if (!authHeader.startsWith("Bearer ")) {
      console.error("[SupabaseAuth] Unsupported Authorization scheme");
      throw new Error("Unauthorized: Only Bearer tokens are supported");
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token || token.split(".").length !== 3) {
      console.error("[SupabaseAuth] Malformed Bearer JWT structure", {
        segmentCount: token ? token.split(".").length : 0,
      });
      throw new Error("Unauthorized: Invalid session token");
    }

    const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      global: {
        fetch: createSupabaseFetch(SUPABASE_PUBLISHABLE_KEY),
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
      auth: {
        storage: undefined,
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) {
      const configuredHost = safeParseHost(SUPABASE_URL);
      console.error(
        "[SupabaseAuth] supabase.auth.getUser(token) failed",
        JSON.stringify({
          configuredHost,
          urlHasWhitespaceOrQuotes: hasWhitespaceOrQuotes(SUPABASE_URL),
          keyFormat: classifySupabaseKey(SUPABASE_PUBLISHABLE_KEY),
          keyLength: SUPABASE_PUBLISHABLE_KEY.length,
          keyHasWhitespaceOrQuotes: hasWhitespaceOrQuotes(SUPABASE_PUBLISHABLE_KEY),
          urlSource: process.env.SUPABASE_URL ? "SUPABASE_URL" : "VITE_SUPABASE_URL",
          keySource: process.env.SUPABASE_PUBLISHABLE_KEY
            ? "SUPABASE_PUBLISHABLE_KEY"
            : process.env.VITE_SUPABASE_PUBLISHABLE_KEY
              ? "VITE_SUPABASE_PUBLISHABLE_KEY"
              : "SUPABASE_ANON_KEY",
          hasUser: Boolean(data?.user),
          token: getSafeTokenDiagnostics(token, configuredHost),
          error: getSafeAuthErrorDetails(error),
        }),
      );
      throw new Error("Unauthorized: Session expired or invalid. Please sign in again.");
    }

    return next({
      context: {
        supabase,
        userId: data.user.id,
        userEmail: data.user.email ?? null,
        user: data.user,
      },
    });
  },
);
