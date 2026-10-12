"use client";

import Link from "next/link";
import { ConnectButton } from "../ConnectButton";
import { Logo } from "../Logo";
import { Badge } from "../ui/Badge";
import { useBulkhead } from "@/lib/bulkhead";

const CLUSTER_TONE = {
  localnet: "warn",
  devnet: "accent",
  "mainnet-beta": "danger",
} as const;

export function AppHeader() {
  const { cluster, protocol } = useBulkhead();

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-canvas/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <Link href="/" className="rounded-[6px]">
            <Logo />
          </Link>
          <span className="hidden h-5 w-px bg-border sm:block" aria-hidden />
          <Link
            href="/app"
            className="hidden rounded-[8px] px-2 py-1.5 text-[13px] font-medium text-muted transition-colors hover:text-text sm:block"
          >
            Dashboard
          </Link>
          <Link
            href="/docs"
            className="hidden rounded-[8px] px-2 py-1.5 text-[13px] font-medium text-muted transition-colors hover:text-text sm:block"
          >
            Docs
          </Link>
        </div>

        <div className="flex items-center gap-3">
          <Badge tone={CLUSTER_TONE[cluster]} dot className="hidden sm:inline-flex">
            {cluster}
          </Badge>
          {protocol ? (
            <span className="num hidden text-[12px] text-faint lg:inline">
              fee {(protocol.feeBps / 100).toFixed(2)}%
            </span>
          ) : null}
          <ConnectButton size="sm" />
        </div>
      </div>
    </header>
  );
}
