import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { Disclaimer } from "@/components/Disclaimer";
import { AuthCard } from "@/components/AuthCard";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/register")({
  head: () => ({
    meta: [
      { title: "Create Account — MediGuide AI" },
      {
        name: "description",
        content:
          "Register for a MediGuide AI account to access educational health guidance and appointment preparation tools.",
      },
    ],
  }),
  component: RegisterPage,
});

function RegisterPage() {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    authClient
      .getSession({ query: { disableCookieCache: true } })
      .then(({ data }) => {
        if (!active) return;
        if (data?.user) {
          navigate({ to: "/dashboard", replace: true });
          return;
        }
        setChecking(false);
      })
      .catch(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12 sm:px-6">
        <AuthCard initialMode="signup" redirectTo="/dashboard" />
        <div className="mt-6">
          <Disclaimer variant="compact" />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
