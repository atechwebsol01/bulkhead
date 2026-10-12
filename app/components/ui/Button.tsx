import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "outline";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "inline-flex items-center justify-center gap-2 font-medium whitespace-nowrap " +
  "rounded-[var(--radius-control)] border transition-colors select-none " +
  "disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer";

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-accent-contrast border-accent hover:bg-accent-strong hover:border-accent-strong",
  secondary:
    "bg-surface-2 text-text border-border hover:bg-surface-3 hover:border-border-strong",
  outline:
    "bg-transparent text-text border-border-strong hover:bg-surface-2",
  ghost: "bg-transparent text-muted border-transparent hover:text-text hover:bg-surface-2",
  danger:
    "bg-transparent text-danger border-danger/45 hover:bg-danger/12 hover:border-danger",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-[13px]",
  md: "h-10 px-4 text-sm",
  lg: "h-12 px-6 text-[15px]",
};

export function buttonClasses(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  extra?: string,
): string {
  return cn(BASE, VARIANTS[variant], SIZES[size], extra);
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
};

export function Button({
  variant = "primary",
  size = "md",
  className,
  type = "button",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button type={type} className={buttonClasses(variant, size, className)} {...rest}>
      {children}
    </button>
  );
}
