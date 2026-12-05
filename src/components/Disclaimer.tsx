import { AlertTriangle, Info } from "lucide-react";

export const DISCLAIMER_TEXT =
  "MediGuide AI provides general educational information only. It does not diagnose, treat, prescribe, or replace advice from a qualified healthcare professional. If you believe you are experiencing a medical emergency, call your local emergency number immediately.";

interface DisclaimerProps {
  variant?: "compact" | "full" | "inline";
  className?: string;
}

export function Disclaimer({ variant = "full", className = "" }: DisclaimerProps) {
  if (variant === "inline") {
    return (
      <p className={`text-xs text-muted-foreground leading-relaxed ${className}`}>
        <span className="font-medium text-foreground">Educational only.</span> {DISCLAIMER_TEXT}
      </p>
    );
  }

  if (variant === "compact") {
    return (
      <div
        role="note"
        aria-label="Medical disclaimer"
        className={`flex gap-2 rounded-lg border bg-surface-muted px-3 py-2 text-xs text-muted-foreground ${className}`}
      >
        <Info className="h-4 w-4 shrink-0 mt-0.5 text-primary" aria-hidden />
        <span>{DISCLAIMER_TEXT}</span>
      </div>
    );
  }

  return (
    <div
      role="note"
      aria-label="Medical disclaimer"
      className={`flex gap-3 rounded-xl border bg-surface p-4 text-sm text-muted-foreground ${className}`}
    >
      <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-warning" aria-hidden />
      <div>
        <p className="font-semibold text-foreground mb-1">Medical disclaimer</p>
        <p className="leading-relaxed">{DISCLAIMER_TEXT}</p>
      </div>
    </div>
  );
}
