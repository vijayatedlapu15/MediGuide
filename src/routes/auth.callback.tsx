import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AlertCircle, Loader2 } from "lucide-react";

export const Route = createFileRoute("/auth/callback")({
  ssr: false,
  head: () => ({ meta: [{ title: "Signing in — MediGuide AI" }] }),
  component: AuthCallbackPage,
});

function AuthCallbackPage() {
  const navigate = useNavigate();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function handleCallback() {
      const params = new URLSearchParams(window.location.search);
      const errorDesc = params.get("error_description") || params.get("error");
      if (errorDesc) {
        if (active) setErrorMsg(errorDesc);
        return;
      }

      const nextParam = params.get("next");
      const safeNext =
        nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")
          ? nextParam
          : "/dashboard";

      const code = params.get("code");
      const tokenHash = params.get("token_hash");
      const type = params.get("type");

      try {
        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
          if (type === "recovery") {
            navigate({ to: "/reset-password", replace: true });
            return;
          }
          navigate({ to: safeNext, replace: true });
          return;
        }

        if (tokenHash && type) {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: type as "signup" | "recovery" | "email" | "magiclink" | "invite" | "email_change",
          });
          if (error) throw error;
          if (type === "recovery") {
            navigate({ to: "/reset-password", replace: true });
            return;
          }
          navigate({ to: safeNext, replace: true });
          return;
        }

        // Implicit/hash-fragment flow handled by detectSessionInUrl
        const { data, error } = await supabase.auth.getUser();
        if (error || !data.user) {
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
