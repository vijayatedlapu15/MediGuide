import { createMiddleware } from "@tanstack/react-start";
import { supabase } from "./client";

// Registered globally in `src/start.ts` so every client->server RPC attaches a fresh Bearer token.
export const attachSupabaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    const { data } = await supabase.auth.getSession();
    let session = data.session;

    // Proactively refresh if the access token is expired or within 60s of expiry
    if (session?.expires_at && session.expires_at * 1000 < Date.now() + 60_000) {
      const { data: refreshed } = await supabase.auth.refreshSession();
      if (refreshed.session) {
        session = refreshed.session;
      }
    }

    const token = session?.access_token;
    return next({
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },
);
