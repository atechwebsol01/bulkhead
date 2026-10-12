import type { ReactNode } from "react";
import { cn } from "./cn";

export function Stat({
  label,
  value,
  hint,
  mono = true,
  align = "left",
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  mono?: boolean;
  align?: "left" | "right";
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1", align === "right" && "items-end text-right", className)}>
      <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">{label}</span>
      <span className={cn("text-[19px] leading-tight font-semibold text-text", mono && "num")}>
        {value}
      </span>
      {hint ? <span className="text-[12px] leading-snug text-muted">{hint}</span> : null}
    </div>
  );
}

export function StatStrip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-border bg-border sm:grid-cols-3 lg:grid-cols-4",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function StatCell({
  label,
  value,
  hint,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="bg-surface px-5 py-4">
      <Stat label={label} value={value} hint={hint} />
    </div>
  );
}
