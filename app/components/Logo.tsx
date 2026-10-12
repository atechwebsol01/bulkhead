import Link from "next/link";
import { cn } from "./ui/cn";

export function Logo({ className, withWordmark = true }: { className?: string; withWordmark?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <svg viewBox="0 0 28 28" className="h-6 w-6 text-accent" aria-hidden fill="none">
        <rect x="1.25" y="1.25" width="25.5" height="25.5" rx="7" stroke="currentColor" strokeWidth="1.6" opacity="0.55" />
        <path d="M6 17.5h16" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        <path d="M6 11.5h16" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" opacity="0.5" />
        <path d="M14 4.5v6.2" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        <circle cx="14" cy="22" r="1.6" fill="currentColor" />
      </svg>
      {withWordmark ? (
        <span className="text-[15px] font-semibold tracking-[-0.015em] text-text">Bulkhead</span>
      ) : null}
    </span>
  );
}

export function LogoLink({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="rounded-[6px] focus-visible:outline-none">
      <Logo />
    </Link>
  );
}
