import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { AlertCircle, Loader2 } from "lucide-react";

export const Route = createFileRoute("/auth/callback")({
  ssr: false,
  head: () => ({ meta: [{ title: "Signing in — MediGuide AI" }] }),
  component: AuthCallbackPage,
});

function formatAuthError(code: string): string {
  const normalized = code.toLowerCase();
  if (normalized.includes("expired")) {
    return "This authentication or verification link has expired. Please request a new one.";
  }
  if (normalized.includes("unable_to_link_account") || normalized.includes("account_not_linked")) {
    return "We could not link this Google sign-in automatically. Please sign in with your verified email and password first.";
  }
  if (normalized.includes("state_mismatch") || normalized.includes("invalid_callback")) {
    return "The sign-in callback check expired or did not match. Please try signing in again.";
  }
  if (normalized.includes("email_not_verified")) {
    return "Please verify your email address before signing in.";
  }
  if (normalized.includes("invalid_token") || normalized.includes("invalid")) {
    return "This authentication or verification link is invalid. Please sign in or request a new link.";
  }
  if (normalized.includes("access_denied")) {
    return "Sign-in was cancelled. You can try again below.";
  }
  return "Authentication could not be completed. Please try signing in again.";
}

function AuthCallbackPage() {
  const navigate = useNavigate();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function handleCallback() {
      const params = new URLSearchParams(window.location.search);
      const errorDesc = params.get("error_description") || params.get("error");
      if (errorDesc) {
        if (active) setErrorMsg(formatAuthError(errorDesc));
        return;
      }

      const nextParam = params.get("next");
      const safeNext =
        nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")
          ? nextParam
          : "/dashboard";

      try {
        const { data, error } = await authClient.getSession({
          query: { disableCookieCache: true },
        });
        if (error || !data?.user) {
          throw new Error("Could not complete authentication. Please sign in again.");
        }
        navigate({ to: safeNext, replace: true });
      } catch (err) {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : "Authentication callback failed.");
        }
      }
    }

    handleCallback();
    return () => {
      active = false;
    };
  }, [navigate]);

  if (errorMsg) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="max-w-md rounded-2xl border bg-card p-6 text-center shadow-elegant space-y-4">
          <AlertCircle className="mx-auto h-8 w-8 text-destructive" aria-hidden />
          <h1 className="text-xl font-semibold">Authentication error</h1>
          <p className="text-sm text-muted-foreground">{errorMsg}</p>
          <Link
            to="/auth"
            className="inline-flex h-10 items-center justify-center rounded-md bg-gradient-primary px-5 text-sm font-medium text-primary-foreground"
          >
            Return to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background">
      <Loader2 className="h-6 w-6 animate-spin text-primary" />
      <p className="text-sm text-muted-foreground">Completing sign in…</p>
    </div>
  );
}
