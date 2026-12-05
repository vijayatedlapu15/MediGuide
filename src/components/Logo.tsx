import { HeartPulse } from "lucide-react";

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <span
        aria-hidden
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-primary text-primary-foreground shadow-soft"
      >
        <HeartPulse className="h-4 w-4" />
      </span>
      <span className="text-lg">
        MediGuide <span className="text-secondary">AI</span>
      </span>
    </span>
  );
}
