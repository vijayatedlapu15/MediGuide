import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { authClient } from "@/lib/auth-client";
import { getAuthCapabilities } from "@/lib/admin.functions";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { Disclaimer } from "@/components/Disclaimer";
import { toast } from "sonner";
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2 } from "lucide-react";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [
      { title: "Forgot Password — MediGuide AI" },
      {
        name: "description",
        content: "Reset your MediGuide AI account password securely via email.",
      },
    ],
  }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const getCapabilitiesFn = useServerFn(getAuthCapabilities);
  const { data: capabilities } = useQuery({
    queryKey: ["auth_capabilities"],
    queryFn: () => getCapabilitiesFn(),
    staleTime: 5 * 60 * 1000,
  });
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const trimmed = email.trim().toLowerCase();
    if (!EMAIL_RE.test(trimmed)) {
      setErrorMsg("Please enter a valid email address.");
      return;
    }

    if (capabilities && !capabilities.emailConfigured) {
      const msg =
        "Password reset emails cannot be sent because email delivery (Gmail SMTP or optional Resend) is not configured on the server yet.";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    setLoading(true);
    try {
      const { error } = await authClient.requestPasswordReset({
        email: trimmed,
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) {
        throw new Error(error.message || "Could not send password reset email.");
      }
      setSent(true);
      toast.success("Password reset link sent");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not send password reset email.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12 sm:px-6">
        <div className="rounded-2xl border bg-card p-6 sm:p-8 shadow-elegant">
          <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Enter your account email and we'll send you a secure link to choose a new password.
          </p>

          {capabilities && !capabilities.emailConfigured && !errorMsg && (
            <div
              role="status"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
              <span>
                Email delivery is not configured on this server yet (missing{" "}
                <code className="font-mono text-xs">GMAIL_USER</code> /{" "}
                <code className="font-mono text-xs">GMAIL_APP_PASSWORD</code>, or optional{" "}
                <code className="font-mono text-xs">RESEND_API_KEY</code> /{" "}
                <code className="font-mono text-xs">EMAIL_FROM</code>).
              </span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
              <span>{errorMsg}</span>
            </div>
          )}

          {sent ? (
            <div
              role="status"
              className="mt-6 space-y-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm text-emerald-800 dark:text-emerald-200"
            >
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" aria-hidden />
                <div>
                  <p className="font-medium">Check your email</p>
                  <p className="mt-1">
                    If an account exists for <span className="font-medium">{email.trim()}</span>, a
                    password reset link has been sent.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSent(false)}
                className="text-xs font-medium underline"
              >
                Send to a different email
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1.5" htmlFor="fp-email">
                  Email address
                </label>
                <input
                  id="fp-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-gradient-primary text-sm font-medium text-primary-foreground shadow-soft disabled:opacity-60"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Send reset link
              </button>
            </form>
          )}

          <div className="mt-6 text-center">
            <Link
              to="/auth"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back to sign in
            </Link>
          </div>
        </div>
        <div className="mt-6">
          <Disclaimer variant="compact" />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
