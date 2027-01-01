import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { authClient } from "@/lib/auth-client";
import {
  deleteUserHealthData,
  exportAllUserData,
  getProfile,
  updateProfile,
} from "@/lib/profile.functions";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  LogOut,
  ShieldCheck,
  Trash2,
  User,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({ meta: [{ title: "Account & Privacy Settings — MediGuide AI" }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const getProfileFn = useServerFn(getProfile);
  const updateProfileFn = useServerFn(updateProfile);
  const exportFn = useServerFn(exportAllUserData);
  const deleteDataFn = useServerFn(deleteUserHealthData);

  const { data, isLoading } = useQuery({
    queryKey: ["profile"],
    queryFn: () => getProfileFn(),
  });

  const [displayName, setDisplayName] = useState("");
  const [age, setAge] = useState("");
  const [sex, setSex] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [confirmDeleteText, setConfirmDeleteText] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (data?.profile) {
      setDisplayName(data.profile.display_name ?? "");
      setAge(data.profile.age ? String(data.profile.age) : "");
      setSex(data.profile.sex ?? "");
      setConsentAccepted(!!data.profile.consent_accepted_at);
    }
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const parsedAge = age.trim() ? Number(age) : null;
      if (parsedAge !== null && (Number.isNaN(parsedAge) || parsedAge < 1 || parsedAge > 125)) {
        throw new Error("Age must be between 1 and 125.");
      }
      return updateProfileFn({
        data: {
          display_name: displayName.trim() || null,
          age: parsedAge,
          sex: (sex || null) as "female" | "male" | "intersex" | "prefer_not_to_say" | null,
          consent_accepted: consentAccepted,
        },
      });
    },
    onSuccess: () => {
      toast.success("Profile and privacy settings saved");
      qc.invalidateQueries({ queryKey: ["profile"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to save settings"),
  });

  const deleteDataMutation = useMutation({
    mutationFn: (deleteAccount: boolean) => deleteDataFn({ data: { deleteAccount } }),
    onSuccess: async (res) => {
      toast.success(res.message);
      setConfirmDeleteText("");
      qc.invalidateQueries();
      if (res.accountDeleted) {
        await qc.cancelQueries();
        qc.clear();
        await authClient.signOut().catch(() => undefined);
        await authClient.getSession({ query: { disableCookieCache: true } }).catch(() => undefined);
        navigate({ to: "/auth", search: { mode: "signin" }, replace: true });
      }
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Deletion failed"),
  });

  async function handleExport() {
    setExporting(true);
    try {
      const payload = await exportFn();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `mediguide-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Your data export has downloaded");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export data");
    } finally {
      setExporting(false);
    }
  }

  async function handleSignOut() {
    await qc.cancelQueries();
    qc.clear();
    await authClient.signOut();
    navigate({ to: "/auth", search: { mode: "signin" }, replace: true });
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Account &amp; Privacy Settings</h1>
        <p className="text-sm text-muted-foreground">
          Manage your optional profile details, AI consent preferences, data export, and deletion.
        </p>
      </div>

      {/* Profile & Consent Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveMutation.mutate();
        }}
        className="rounded-xl border bg-card p-6 space-y-5"
      >
        <div className="flex items-center gap-2">
          <User className="h-4 w-4 text-primary" />
          <h2 className="font-semibold">User Profile</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="set-email">
              Account email
            </label>
            <input
              id="set-email"
              value={data?.email ?? ""}
              disabled
              className="w-full h-10 rounded-md border bg-muted px-3 text-sm text-muted-foreground"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="set-name">
              Display name
            </label>
            <input
              id="set-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Optional"
              className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="set-age">
              Age <span className="text-xs font-normal text-muted-foreground">(optional)</span>
            </label>
            <input
              id="set-age"
              type="number"
              min={1}
              max={125}
              value={age}
              onChange={(e) => setAge(e.target.value)}
              placeholder="e.g. 34"
              className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5" htmlFor="set-sex">
              Sex <span className="text-xs font-normal text-muted-foreground">(optional)</span>
            </label>
            <select
              id="set-sex"
              value={sex}
              onChange={(e) => setSex(e.target.value)}
              className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Not specified</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="intersex">Intersex</option>
              <option value="prefer_not_to_say">Prefer not to say</option>
            </select>
          </div>
        </div>

        <div className="rounded-lg border bg-surface p-4 space-y-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold">Privacy &amp; AI Context Consent</h3>
          </div>
          <label className="flex items-start gap-3 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={consentAccepted}
              onChange={(e) => setConsentAccepted(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border"
            />
            <span className="text-muted-foreground">
              Allow MediGuide AI to include my optional age and sex when I explicitly choose to
              share profile context during an AI Assistant conversation. You can revoke this at any
              time.
            </span>
          </label>
        </div>

        <button
          type="submit"
          disabled={saveMutation.isPending}
          className="inline-flex h-10 items-center gap-2 rounded-md bg-gradient-primary px-5 text-sm font-medium text-primary-foreground shadow-soft disabled:opacity-60"
        >
          {saveMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
          Save changes
        </button>
      </form>

      {/* Data Export */}
      <section className="rounded-xl border bg-card p-6 space-y-3">
        <h2 className="font-semibold">Export Your Data</h2>
        <p className="text-sm text-muted-foreground">
          Download a JSON copy of your profile, AI conversations, symptom checks, medication
          lookups, saved lab reports, and appointment preparation notes.
        </p>
        <button
          type="button"
          onClick={handleExport}
          disabled={exporting}
          className="inline-flex h-10 items-center gap-2 rounded-md border px-4 text-sm font-medium hover:bg-muted disabled:opacity-60"
        >
          {exporting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          Download JSON export
        </button>
      </section>

      {/* Data & Account Deletion */}
      <section className="rounded-xl border border-destructive/40 bg-destructive/5 p-6 space-y-4">
        <div className="flex items-center gap-2 text-destructive">
          <AlertTriangle className="h-5 w-5" />
          <h2 className="font-semibold">Delete Health Data</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          Permanently delete all your saved AI conversations, lab reports, medication lookups, and
          appointment notes. Type{" "}
          <code className="font-mono font-semibold text-foreground">DELETE</code> to enable
          deletion.
        </p>
        <input
          value={confirmDeleteText}
          onChange={(e) => setConfirmDeleteText(e.target.value)}
          placeholder='Type "DELETE" to confirm'
          aria-label="Confirm deletion by typing DELETE"
          className="w-full max-w-xs h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={confirmDeleteText !== "DELETE" || deleteDataMutation.isPending}
            onClick={() => deleteDataMutation.mutate(false)}
            className="inline-flex h-10 items-center gap-2 rounded-md border border-destructive text-destructive px-4 text-sm font-medium hover:bg-destructive/10 disabled:opacity-50"
          >
            {deleteDataMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="h-4 w-4" />
            )}
            Delete all saved health data
          </button>
          <button
            type="button"
            disabled={confirmDeleteText !== "DELETE" || deleteDataMutation.isPending}
            onClick={() => deleteDataMutation.mutate(true)}
            className="inline-flex h-10 items-center gap-2 rounded-md bg-destructive px-4 text-sm font-medium text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
            Delete data &amp; account
          </button>
        </div>
      </section>

      {/* Sign out */}
      <div className="pt-2">
        <button
          type="button"
          onClick={handleSignOut}
          className="inline-flex h-10 items-center gap-2 rounded-md border px-4 text-sm font-medium hover:bg-muted"
        >
          <LogOut className="h-4 w-4" /> Sign out of this device
        </button>
      </div>
    </div>
  );
}
