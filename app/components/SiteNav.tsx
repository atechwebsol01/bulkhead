"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "./Logo";
import { buttonClasses } from "./ui/Button";
import { cn } from "./ui/cn";

const LINKS: Array<{ href: string; label: string }> = [
  { href: "/docs", label: "Docs" },
  { href: "/security", label: "Security" },
  { href: "/#roadmap", label: "Roadmap" },
];

export function SiteNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-canvas/85 backdrop-blur-md">
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5" aria-label="Primary">
        <Link href="/" className="shrink-0 rounded-[6px]">
          <Logo />
        </Link>

        <div className="hidden items-center gap-1 md:flex">
          {LINKS.map((link) => {
            const active = pathname === link.href.replace("/#roadmap", "/");
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  "rounded-[8px] px-3 py-2 text-[13px] font-medium transition-colors",
                  active ? "text-text" : "text-muted hover:text-text",
                )}
              >
                {link.label}
              </Link>
            );
          })}
        </div>

        <div className="hidden items-center gap-2 md:flex">
          <Link href="/app" className={buttonClasses("primary", "sm")}>
            Launch app
          </Link>
        </div>

        <button
          type="button"
          className="grid h-9 w-9 place-items-center rounded-[8px] border border-border text-muted md:hidden"
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((v) => !v)}
        >
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" aria-hidden>
            {open ? (
              <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            ) : (
              <path d="M3 6h14M3 10h14M3 14h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            )}
          </svg>
        </button>
      </nav>

      {open ? (
        <div id="mobile-nav" className="border-t border-border bg-surface px-5 py-3 md:hidden">
          <div className="flex flex-col gap-1">
            {LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-[8px] px-3 py-2.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-text"
              >
                {link.label}
              </Link>
            ))}
            <Link href="/app" className={buttonClasses("primary", "md", "mt-2")}>
              Launch app
            </Link>
          </div>
        </div>
      ) : null}
    </header>
  );
}
