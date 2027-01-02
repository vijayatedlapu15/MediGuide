import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getMyRoles, listAuditLogs } from "@/lib/admin.functions";
import { Shield } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({ meta: [{ title: "Admin — MediGuide AI" }] }),
  component: AdminPage,
});

function AdminPage() {
  const getMyRolesFn = useServerFn(getMyRoles);
  const listAuditLogsFn = useServerFn(listAuditLogs);

  const { data: roleInfo } = useQuery({
    queryKey: ["my_roles"],
    queryFn: () => getMyRolesFn(),
  });

  const isAdmin = roleInfo?.isAdmin ?? false;

  const { data: audit } = useQuery({
    queryKey: ["audit_log"],
    enabled: isAdmin,
    queryFn: () => listAuditLogsFn(),
  });

  if (!roleInfo) return <p className="text-sm text-muted-foreground">Loading…</p>;

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-md text-center py-16">
        <Shield className="mx-auto h-10 w-10 text-muted-foreground" />
        <h1 className="mt-4 text-xl font-semibold">Admin only</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          You don't have admin permissions. Ask a database owner to add the <code>admin</code> role
          for your account in <code>user_roles</code>.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Admin Dashboard</h1>
        <p className="text-sm text-muted-foreground">Audit log (latest 100 entries).</p>
      </div>
      <div className="rounded-xl border bg-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted text-xs uppercase text-muted-foreground">
            <tr>
              <th className="text-left p-3">When</th>
              <th className="text-left p-3">Action</th>
              <th className="text-left p-3">User</th>
            </tr>
          </thead>
          <tbody>
            {audit?.length ? (
              audit.map((a) => (
                <tr key={a.id} className="border-t">
                  <td className="p-3 text-muted-foreground">
                    {new Date(a.created_at).toLocaleString()}
                  </td>
                  <td className="p-3">{a.action}</td>
                  <td className="p-3 text-xs text-muted-foreground">
                    {a.user_id?.slice(0, 8) ?? "—"}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={3} className="p-6 text-center text-muted-foreground">
                  No audit entries yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
