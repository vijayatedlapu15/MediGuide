import {
  createFileRoute,
  Outlet,
  redirect,
  Link,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { authClient } from "@/lib/auth-client";
import { getMyRoles } from "@/lib/admin.functions";
import { Logo } from "@/components/Logo";
import {
  LayoutDashboard,
  MessageCircle,
  Stethoscope,
  Pill,
  FlaskConical,
  CalendarClock,
  Settings,
  Shield,
  LogOut,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data, error } = await authClient.getSession({
      query: { disableCookieCache: true },
    });
    if (error || !data?.user) {
      throw redirect({
        to: "/auth",
        search: {
          mode: "signin",
          redirect: location.pathname + (location.searchStr || ""),
        },
      });
    }
    return { user: data.user };
  },
  component: AuthedLayout,
});

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/assistant", label: "AI Assistant", icon: MessageCircle },
  { to: "/symptoms", label: "Symptom Guidance", icon: Stethoscope },
  { to: "/medications", label: "Medications", icon: Pill },
  { to: "/labs", label: "Lab Explainer", icon: FlaskConical },
  { to: "/appointments", label: "Appointments", icon: CalendarClock },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

function AuthedLayout() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const getMyRolesFn = useServerFn(getMyRoles);
  const { data: sessionData, isPending: sessionPending } = authClient.useSession();

  const { data: roleInfo } = useQuery({
    queryKey: ["my_roles", sessionData?.user?.id],
    enabled: Boolean(sessionData?.user?.id),
    queryFn: () => getMyRolesFn(),
  });
  const isAdmin = roleInfo?.isAdmin ?? false;

  useEffect(() => {
    if (!sessionPending && !sessionData?.user) {
      qc.cancelQueries();
      qc.clear();
      navigate({ to: "/auth", search: { mode: "signin" }, replace: true });
    }
  }, [sessionPending, sessionData, navigate, qc]);

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await authClient.signOut();
    navigate({ to: "/auth", search: { mode: "signin" }, replace: true });
  }

  const navItems = isAdmin
    ? [...NAV, { to: "/admin" as const, label: "Admin", icon: Shield }]
    : NAV;

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="hidden md:flex w-64 shrink-0 flex-col border-r bg-card px-4 py-6 print:hidden">
        <Link to="/dashboard" className="mb-8 px-1">
          <Logo />
        </Link>
        <nav aria-label="Workspace" className="flex-1 space-y-1">
          {navItems.map(({ to, label, icon: Icon }) => {
            const active = pathname === to || pathname.startsWith(to + "/");
            return (
              <Link
                key={to}
                to={to}
                className={
                  "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors " +
                  (active
                    ? "bg-primary text-primary-foreground font-medium"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground")
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {label}
              </Link>
            );
          })}
        </nav>
        <button
          onClick={signOut}
          className="mt-4 inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="md:hidden sticky top-0 z-30 border-b bg-background/90 backdrop-blur px-4 py-3 flex items-center justify-between print:hidden">
          <Link to="/dashboard">
            <Logo />
          </Link>
          <button
            onClick={signOut}
            className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </header>

        <nav
          aria-label="Mobile workspace"
          className="md:hidden overflow-x-auto border-b bg-card px-2 py-2 flex gap-1.5 print:hidden"
        >
          {navItems.map(({ to, label, icon: Icon }) => {
            const active = pathname === to || pathname.startsWith(to + "/");
            return (
              <Link
                key={to}
                to={to}
                className={
                  "flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs " +
                  (active
                    ? "bg-primary text-primary-foreground font-medium"
                    : "text-muted-foreground bg-muted/50 hover:bg-muted")
                }
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </Link>
            );
          })}
        </nav>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
