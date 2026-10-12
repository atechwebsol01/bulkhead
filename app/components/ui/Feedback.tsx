import type { ReactNode } from "react";
import { cn } from "./cn";

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cn(
        "inline-block h-4 w-4 animate-spin rounded-full border-2 border-border-strong border-t-accent",
        className,
      )}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("animate-pulse-slow rounded-[8px] bg-surface-3", className)}
    />
  );
}

export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-[var(--radius-card)] border border-dashed border-border bg-surface/50 px-6 py-12 text-center",
        className,
      )}
    >
      <h3 className="text-sm font-semibold text-text">{title}</h3>
      {description ? <p className="max-w-sm text-[13px] leading-relaxed text-muted">{description}</p> : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  );
}

export function ErrorNote({
  children,
  onRetry,
  className,
}: {
  children: ReactNode;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-danger/45 bg-danger/10 px-4 py-3 text-[13px] text-text",
        className,
      )}
    >
      <span className="flex items-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-danger" aria-hidden />
        <span>{children}</span>
      </span>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-[6px] border border-danger/45 px-2.5 py-1 text-[12px] font-medium text-danger transition-colors hover:bg-danger/15"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function Notice({
  tone = "info",
  title,
  children,
  className,
}: {
  tone?: "info" | "warn" | "danger";
  title?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const tones = {
    info: "border-border bg-surface-2 text-muted",
    warn: "border-warn/40 bg-warn/10 text-text",
    danger: "border-danger/45 bg-danger/10 text-text",
  } as const;
  return (
    <div className={cn("rounded-[var(--radius-control)] border px-4 py-3 text-[13px] leading-relaxed", tones[tone], className)}>
      {title ? <p className="mb-1 font-semibold text-text">{title}</p> : null}
      {children}
    </div>
  );
}
