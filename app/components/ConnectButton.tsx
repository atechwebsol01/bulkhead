"use client";

import { useState } from "react";
import { Address } from "./ui/Address";
import { Button } from "./ui/Button";
import { Spinner } from "./ui/Feedback";
import { useBulkhead } from "@/lib/bulkhead";

/**
 * Connect / disconnect. Drives the app's own `connect()` — not the wallet
 * modal — so the demo is deterministic with no extension installed.
 */
export function ConnectButton({ size = "sm" }: { size?: "sm" | "md" | "lg" }) {
  const { connected, walletAddress, connect, disconnect, loading } = useBulkhead();
  const [busy, setBusy] = useState(false);

  async function onConnect() {
    setBusy(true);
    try {
      await connect();
    } finally {
      setBusy(false);
    }
  }

  async function onDisconnect() {
    setBusy(true);
    try {
      await disconnect();
    } finally {
      setBusy(false);
    }
  }

  if (connected && walletAddress) {
    return (
      <div className="flex items-center gap-2">
        <span className="hidden items-center gap-2 rounded-[var(--radius-control)] border border-border bg-surface-2 px-3 py-1.5 sm:inline-flex">
          <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden />
          <Address value={walletAddress} />
        </span>
        <Button variant="ghost" size={size} onClick={onDisconnect} disabled={busy || loading}>
          {busy ? <Spinner className="h-3.5 w-3.5" /> : null}
          Disconnect
        </Button>
      </div>
    );
  }

  return (
    <Button variant="primary" size={size} onClick={onConnect} disabled={busy}>
      {busy ? <Spinner className="h-3.5 w-3.5" /> : null}
      Connect wallet
    </Button>
  );
}
