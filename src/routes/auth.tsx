import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { Disclaimer } from "@/components/Disclaimer";
import { AuthCard } from "@/components/AuthCard";
import { Loader2 } from "lucide-react";

const authSearchSchema = z.object({
  mode: z.enum(["signin", "signup"]).optional(),
  redirect: z.string().optional(),
});

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — MediGuide AI" },
      {
        name: "description",
        content:
          "Sign in or create your MediGuide AI account. Educational health information with clear safety guidance.",
      },
    ],
  }),
  validateSearch: (s) => authSearchSchema.parse(s),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [checking, setChecking] = useState(true);

  const safeRedirect =
    search.redirect && search.redirect.startsWith("/") && !search.redirect.startsWith("//")
      ? search.redirect
      : "/dashboard";

  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(async ({ data, error }) => {
      if (!active) return;
      if (data.user && !error) {
        navigate({ to: safeRedirect, replace: true });
        return;
      }
      // Clear any stale/invalid session in localStorage so /auth <-> /dashboard cannot loop
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) {
        await supabase.auth.signOut({ scope: "local" });
      }
      if (active) setChecking(false);
    });
    return () => {
      active = false;
    };
  }, [navigate, safeRedirect]);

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
        <AuthCard
          key={search.mode ?? "signin"}
          initialMode={search.mode === "signup" ? "signup" : "signin"}
          redirectTo={safeRedirect}
        />
        <div className="mt-6">
          <Disclaimer variant="compact" />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
