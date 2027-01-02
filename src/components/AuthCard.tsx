import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { authClient } from "@/lib/auth-client";
import { getAuthCapabilities } from "@/lib/admin.functions";
import { toast } from "sonner";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, MailCheck } from "lucide-react";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface AuthCardProps {
  initialMode?: "signin" | "signup";
  redirectTo?: string;
  onModeChange?: (mode: "signin" | "signup") => void;
}

export function AuthCard({
  initialMode = "signin",
  redirectTo = "/dashboard",
  onModeChange,
}: AuthCardProps) {
  const navigate = useNavigate();
  const getCapabilitiesFn = useServerFn(getAuthCapabilities);
  const { data: capabilities } = useQuery({
    queryKey: ["auth_capabilities"],
    queryFn: () => getCapabilitiesFn(),
    staleTime: 5 * 60 * 1000,
  });

  const [mode, setMode] = useState<"signin" | "signup">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [name, setName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [needsVerificationEmail, setNeedsVerificationEmail] = useState<string | null>(null);

  const safeRedirect =
    redirectTo && redirectTo.startsWith("/") && !redirectTo.startsWith("//")
      ? redirectTo
      : "/dashboard";

  function switchMode(next: "signin" | "signup") {
    setMode(next);
    setErrorMsg(null);
    setInfoMsg(null);
    setNeedsVerificationEmail(null);
    onModeChange?.(next);
  }

  async function handleResendVerification() {
    const targetEmail = (needsVerificationEmail ?? email).trim().toLowerCase();
    if (!EMAIL_RE.test(targetEmail)) return;
    if (capabilities && !capabilities.emailConfigured) {
      const msg =
        "Verification email delivery is not configured on the server yet (missing GMAIL_USER / GMAIL_APP_PASSWORD or fallback RESEND_API_KEY / EMAIL_FROM).";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }
    setResending(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const { error } = await authClient.sendVerificationEmail({
        email: targetEmail,
        callbackURL: `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeRedirect)}`,
      });
      if (error) {
        throw new Error(error.message || "Could not resend verification email");
      }
      const msg = `Verification email resent to ${targetEmail}. Please check your inbox and spam folder.`;
      setInfoMsg(msg);
      toast.success("Verification email resent");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not resend verification email";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setResending(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setNeedsVerificationEmail(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) {
      setErrorMsg("Email address is required.");
      return;
    }
    if (!EMAIL_RE.test(trimmedEmail)) {
      setErrorMsg("Please enter a valid email address.");
      return;
    }
    if (!password) {
      setErrorMsg("Password is required.");
      return;
    }
    if (password.length < 8) {
      setErrorMsg("Password must be at least 8 characters long.");
      return;
    }

    if (mode === "signup" && confirmPassword !== password) {
      setErrorMsg("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      if (mode === "signup") {
        const displayName = name.trim() || trimmedEmail.split("@")[0];
        let verificationEmailStatus: "sent" | "failed" | "skipped" | null = null;
        let verificationEmailError: string | null = null;
        const { data, error } = await authClient.signUp.email(
          {
            email: trimmedEmail,
            password,
            name: displayName,
            callbackURL: `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeRedirect)}`,
          },
          {
            onSuccess(ctx) {
              const status = ctx.response.headers.get("x-mediguide-verification-email");
              if (status === "sent" || status === "failed" || status === "skipped") {
                verificationEmailStatus = status;
              }
              const rawErr = ctx.response.headers.get("x-mediguide-verification-error");
              if (status === "failed") {
                try {
                  verificationEmailError = rawErr
                    ? decodeURIComponent(rawErr)
                    : "Verification email could not be delivered right now.";
                } catch {
                  verificationEmailError =
                    rawErr || "Verification email could not be delivered right now.";
                }
              }
            },
          },
        );

        if (error) {
          const code = error.code ?? "";
          const lower = (error.message ?? "").toLowerCase();
          if (
            code === "USER_ALREADY_EXISTS" ||
            code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" ||
            lower.includes("already exists") ||
            lower.includes("already registered")
          ) {
            throw new Error(
              "An account with this email already exists. Please sign in or reset your password.",
            );
          }
          throw new Error(error.message || "Could not create your account. Please try again.");
        }

        if (data?.token) {
          await authClient.getSession({ query: { disableCookieCache: true } });
          toast.success("Welcome to MediGuide AI!");
          navigate({ to: safeRedirect, replace: true });
          return;
        }

        setNeedsVerificationEmail(trimmedEmail);
        if (capabilities && !capabilities.emailConfigured) {
          setErrorMsg(
            "Your account was created, but email delivery is not configured on the server yet (missing GMAIL_USER / GMAIL_APP_PASSWORD or fallback RESEND_API_KEY / EMAIL_FROM). Verification email could not be sent.",
          );
          toast.warning("Account created — email delivery is not configured on the server.");
        } else if (verificationEmailError || verificationEmailStatus === "failed") {
          setErrorMsg(
            `Your account was created for ${trimmedEmail}, but the verification email could not be sent: ${verificationEmailError ?? "Email delivery failed."}`,
          );
          toast.error("Account created, but verification email failed to send.");
        } else if (verificationEmailStatus === "sent") {
          setInfoMsg(
            `Account created! We sent a verification link to ${trimmedEmail}. Please confirm your email before signing in.`,
          );
          toast.success("Account created — check your email to verify your address.");
        } else {
          setErrorMsg(
            `No verification email was dispatched for ${trimmedEmail}. If you previously registered this email without verifying it, click "Resend verification email" below (or sign in / reset your password if already verified).`,
          );
          toast.info("No automatic email sent — use Resend verification email if unverified.");
        }
      } else {
        const { data, error } = await authClient.signIn.email({
          email: trimmedEmail,
          password,
          rememberMe: true,
        });

        if (error) {
          const code = error.code ?? "";
          const lower = (error.message ?? "").toLowerCase();
          if (
            code === "EMAIL_NOT_VERIFIED" ||
            error.status === 403 ||
            lower.includes("email not verified") ||
            lower.includes("verify your email")
          ) {
            setNeedsVerificationEmail(trimmedEmail);
            throw new Error(
              "Your email address has not been confirmed yet. Please check your inbox or resend the verification email below.",
            );
          }
          if (
            code === "INVALID_EMAIL_OR_PASSWORD" ||
            error.status === 401 ||
            lower.includes("invalid email or password") ||
            lower.includes("invalid password")
          ) {
            throw new Error(
              "Invalid email or password. Please check your credentials and try again.",
            );
          }
          throw new Error(error.message || "Sign in failed. Please try again.");
        }

        if (!data?.user) {
          throw new Error("Sign in completed without an active session. Please try again.");
        }

        await authClient.getSession({ query: { disableCookieCache: true } });
        toast.success("Signed in successfully");
        navigate({ to: safeRedirect, replace: true });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Authentication failed. Please try again.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setErrorMsg(null);
    setInfoMsg(null);

    if (capabilities && !capabilities.googleOAuthEnabled) {
      const msg = capabilities.googleOAuthStatus?.reason
        ? `${capabilities.googleOAuthStatus.reason} Please sign in with email and password.`
        : "Google sign-in is not currently configured on the server. Please sign in with email and password.";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    setLoading(true);
    try {
      const { error } = await authClient.signIn.social({
        provider: "google",
        callbackURL: `${window.location.origin}${safeRedirect}`,
        errorCallbackURL: `${window.location.origin}/auth/callback`,
      });
      if (error) {
        throw new Error(error.message || "Google sign-in failed");
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Google sign-in failed";
      const lower = raw.toLowerCase();
      const friendly =
        lower.includes("provider") || lower.includes("not found") || lower.includes("not enabled")
          ? "Google sign-in is not currently enabled on the authentication server. Please sign in with email and password."
          : raw;
      setErrorMsg(friendly);
      toast.error(friendly);
      setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl border bg-card p-6 sm:p-8 shadow-elegant">
      <h1 className="text-2xl font-semibold tracking-tight">
        {mode === "signin" ? "Welcome back" : "Create your account"}
      </h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        {mode === "signin"
          ? "Sign in to continue to MediGuide AI."
          : "Educational health guidance — never a substitute for a clinician."}
      </p>

      {mode === "signup" && capabilities?.emailConfigured && capabilities.emailSandboxOnly && (
        <div
          role="note"
          className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
          <span>
            Email sender is currently using Resend's testing domain (
            <code className="font-mono">@resend.dev</code>). Verification emails can only reach the
            Resend account owner until Gmail SMTP (<code className="font-mono">GMAIL_USER</code> /{" "}
            <code className="font-mono">GMAIL_APP_PASSWORD</code>) or a verified custom domain is
            configured.
          </span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
          <div className="space-y-2">
            <p>{errorMsg}</p>
            {needsVerificationEmail && (
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={resending}
                className="inline-flex items-center gap-1.5 rounded-md border border-destructive/30 bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-60"
              >
                {resending ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <MailCheck className="h-3 w-3" />
                )}
                Resend verification email
              </button>
            )}
          </div>
        </div>
      )}

      {infoMsg && (
        <div
          role="status"
          className="mt-4 flex items-start gap-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
          <div className="space-y-2">
            <p>{infoMsg}</p>
            {needsVerificationEmail && (
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={resending}
                className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-60"
              >
                {resending ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <MailCheck className="h-3 w-3" />
                )}
                Resend verification email
              </button>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={handleGoogle}
        disabled={loading}
        aria-disabled={capabilities ? !capabilities.googleOAuthEnabled : undefined}
        className={`mt-6 flex h-10 w-full items-center justify-center gap-2 rounded-md border bg-background text-sm font-medium hover:bg-muted disabled:opacity-60 ${
          capabilities && !capabilities.googleOAuthEnabled ? "opacity-75" : ""
        }`}
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden>
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.56c2.08-1.92 3.28-4.74 3.28-8.1Z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.65l-3.56-2.77c-.99.66-2.25 1.06-3.72 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.18a11 11 0 0 0 0 9.9l3.66-2.84Z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.05l3.66 2.84C6.71 7.3 9.14 5.38 12 5.38Z"
          />
        </svg>
        Continue with Google
      </button>

      {capabilities && !capabilities.googleOAuthEnabled && (
        <p
          role="status"
          className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-muted-foreground"
        >
          Google Sign-In is unavailable:{" "}
          {capabilities.googleOAuthStatus?.reason ??
            "missing GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server."}{" "}
          Email and password sign-in remain active.
        </p>
      )}

      <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" /> or {mode === "signin" ? "sign in" : "sign up"}{" "}
        with email <span className="h-px flex-1 bg-border" />
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {mode === "signup" && (
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="auth-name">
              Full name{" "}
              <span className="text-xs font-normal text-muted-foreground">(optional)</span>
            </label>
            <input
              id="auth-name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              placeholder="Your name"
            />
          </div>
        )}

        <div>
          <label className="block text-sm font-medium mb-1.5" htmlFor="auth-email">
            Email
          </label>
          <input
            id="auth-email"
            type="email"
            required
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-sm font-medium" htmlFor="auth-password">
              Password
            </label>
            {mode === "signin" && (
              <Link to="/forgot-password" className="text-xs text-primary hover:underline">
                Forgot password?
              </Link>
            )}
          </div>
          <div className="relative">
            <input
              id="auth-password"
              type={showPassword ? "text" : "password"}
              required
              minLength={8}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              placeholder={mode === "signup" ? "At least 8 characters" : "Enter your password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-10 rounded-md border bg-background pl-3 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mode === "signup" && (
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="auth-confirm-password">
              Confirm password
            </label>
            <input
              id="auth-confirm-password"
              type={showPassword ? "text" : "password"}
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="Re-enter your password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-gradient-primary text-sm font-medium text-primary-foreground shadow-soft disabled:opacity-60"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          {mode === "signin" ? "Sign in" : "Create account"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        {mode === "signin" ? "New to MediGuide AI?" : "Already have an account?"}{" "}
        <button
          type="button"
          onClick={() => switchMode(mode === "signin" ? "signup" : "signin")}
          className="text-primary font-medium hover:underline"
        >
          {mode === "signin" ? "Create an account" : "Sign in"}
        </button>
      </p>

      <p className="mt-4 text-center text-xs text-muted-foreground">
        By continuing you agree to our{" "}
        <Link to="/terms" className="underline">
          Terms
        </Link>{" "}
        and{" "}
        <Link to="/privacy" className="underline">
          Privacy
        </Link>
        .
      </p>
    </div>
  );
}
