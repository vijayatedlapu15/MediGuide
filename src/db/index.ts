import { Pool } from "@neondatabase/serverless";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

let _db: NeonDatabase<typeof schema> | undefined;

function createNeonDb(): NeonDatabase<typeof schema> {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error(
      "Missing DATABASE_URL environment variable. Configure your Neon PostgreSQL pooled connection string in .env.",
    );
  }
  const pool = new Pool({ connectionString });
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
