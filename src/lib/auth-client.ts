import { createAuthClient } from "better-auth/react";

const baseURL = import.meta.env.VITE_BETTER_AUTH_URL?.trim() || undefined;

export const authClient = createAuthClient({
  ...(baseURL ? { baseURL } : {}),
});
