"use client";

import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { useId } from "react";
import { cn } from "./cn";

const CONTROL =
  "w-full rounded-[var(--radius-control)] border border-border bg-surface-2 px-3 text-sm text-text " +
  "placeholder:text-faint transition-colors hover:border-border-strong " +
  "focus:border-accent focus:outline-none disabled:opacity-50";

export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-[12px] font-medium tracking-[0.01em] text-muted">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-[12px] font-medium text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[12px] leading-snug text-faint">{hint}</p>
      ) : null}
    </div>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { mono?: boolean };

export function Input({ className, mono, ...rest }: InputProps) {
  return (
    <input
      className={cn(CONTROL, "h-10", mono && "num", className)}
      {...rest}
    />
  );
}

export function AmountInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <Input mono inputMode="decimal" autoComplete="off" className={className} {...rest} />;
}

export function Select({
  className,
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  return (
    <select className={cn(CONTROL, "h-10 cursor-pointer pr-8", className)} {...rest}>
      {children}
    </select>
  );
}

export function Checkbox({
  label,
  description,
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; description?: ReactNode }) {
  const id = useId();
  return (
    <label
      htmlFor={rest.id ?? id}
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border border-border bg-surface-2 px-3 py-2.5 transition-colors hover:border-border-strong",
        className,
      )}
    >
      <input
        id={rest.id ?? id}
        type="checkbox"
        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[var(--color-accent)]"
        {...rest}
      />
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-text">{label}</span>
        {description ? (
          <span className="mt-0.5 block text-[12px] leading-snug text-muted">{description}</span>
        ) : null}
      </span>
    </label>
  );
}
