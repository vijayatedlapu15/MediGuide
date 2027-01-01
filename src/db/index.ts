import dns from "node:dns";
import ws from "ws";
import { neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

let _db: NeonDatabase<typeof schema> | undefined;

function isTransientWsConnectError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const rec = err as { code?: unknown; type?: unknown; message?: unknown; error?: unknown };
  // Never retry Postgres SQLSTATE errors (5 alphanumeric chars like "23505")
  if (typeof rec.code === "string" && /^[0-9A-Z]{5}$/.test(rec.code)) {
    return false;
  }
  if (rec.type === "error") return true;
  if (
    typeof rec.code === "string" &&
    ["ENOTFOUND", "ECONNRESET", "ETIMEDOUT", "EREFUSED"].includes(rec.code)
  ) {
    return true;
  }
  const msg = typeof rec.message === "string" ? rec.message : "";
  return /WebSocket|ECONNRESET|ETIMEDOUT|ENOTFOUND|Connection terminated unexpectedly/i.test(msg);
}

async function withConnectRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [600, 1200];
  let lastErr: unknown;
  for (let i = 0; i <= delays.length; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i === delays.length || !isTransientWsConnectError(err)) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, delays[i]));
    }
  }
  throw lastErr;
}

function createNeonDb(): NeonDatabase<typeof schema> {
  // Prefer IPv4 DNS results so local dual-stack/router resolvers do not stall or fail on IPv6 WebSocket upgrades
  if (typeof dns.setDefaultResultOrder === "function") {
    dns.setDefaultResultOrder("ipv4first");
  }

  // Use standard Node `ws` TLS WebSocket client instead of Node's built-in undici WebSocket,
  // which intermittently fails Neon WebSocket handshakes on Node 22+/26+
  neonConfig.webSocketConstructor = ws;

  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error(
      "Missing DATABASE_URL environment variable. Configure your Neon PostgreSQL pooled connection string in .env.",
    );
  }
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 15_000,
  });

  // Absorb Neon scale-to-zero cold-start WebSocket handshake blips transparently
  const rawConnect = pool.connect.bind(pool);
  pool.connect = ((...args: unknown[]) => {
    if (args.length === 0) {
      return withConnectRetry(() => rawConnect());
    }
    return (rawConnect as (...a: unknown[]) => unknown)(...args);
  }) as typeof pool.connect;

  const rawQuery = pool.query.bind(pool);
  pool.query = ((...args: unknown[]) => {
    const hasCallback = typeof args[args.length - 1] === "function";
    if (hasCallback) {
      return (rawQuery as (...a: unknown[]) => unknown)(...args);
    }
    return withConnectRetry(() => (rawQuery as (...a: unknown[]) => Promise<unknown>)(...args));
  }) as typeof pool.query;

  return drizzle({ client: pool, schema });
}

export function getDb(): NeonDatabase<typeof schema> {
  if (!_db) {
    _db = createNeonDb();
  }
  return _db;
}

export const db = new Proxy({} as NeonDatabase<typeof schema>, {
  get(_, prop, receiver) {
    return Reflect.get(getDb(), prop, receiver);
  },
});
