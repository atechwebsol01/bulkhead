"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "./cn";
import { shortenAddress } from "@/lib/format";

/**
 * A base58 address rendered in mono with a copy-to-clipboard control.
 * Falls back gracefully when the Clipboard API is unavailable (non-HTTPS).
 */
export function Address({
  value,
  chars = 4,
  full = false,
  label,
  className,
}: {
  value: string;
  chars?: number;
  full?: boolean;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const copy = useCallback(async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const el = document.createElement("textarea");
        el.value = value;
        el.setAttribute("readonly", "");
        el.style.position = "fixed";
        el.style.opacity = "0";
        document.body.appendChild(el);
        el.select();
        document.execCommand("copy");
        document.body.removeChild(el);
      }
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard blocked — the title still exposes the full value */
    }
  }, [value]);

  const display = full ? value : shortenAddress(value, chars);

  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span className="num text-[13px] text-text" title={value}>
        {label ? <span className="mr-1 text-faint">{label}</span> : null}
        {display}
      </span>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Copied" : `Copy ${value} to clipboard`}
        title={copied ? "Copied" : "Copy address"}
        className="grid h-6 w-6 shrink-0 place-items-center rounded-[6px] border border-transparent text-faint transition-colors hover:border-border hover:bg-surface-2 hover:text-text"
      >
        {copied ? (
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden fill="none">
            <path d="M3.5 8.5 6.5 11.5 12.5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden fill="none">
            <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
            <path d="M10.5 5.5v-1A1.5 1.5 0 0 0 9 3H4a1.5 1.5 0 0 0-1.5 1.5v5A1.5 1.5 0 0 0 4 11h1.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
        )}
      </button>
    </span>
  );
}
