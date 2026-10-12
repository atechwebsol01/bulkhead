"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorNote, Notice, Skeleton } from "@/components/ui/Feedback";
import { ConnectButton } from "@/components/ConnectButton";
import { VaultCard } from "@/components/app/VaultCard";
import { ProtocolStats } from "@/components/app/ProtocolStats";
import { CreateVaultDialog } from "@/components/app/CreateVaultDialog";
import { useBulkhead } from "@/lib/bulkhead";

export default function DashboardPage() {
  const { protocol, vaults, loading, error, connected, refresh, createVault } = useBulkhead();
  const [dialogOpen, setDialogOpen] = useState(false);

  const showSkeletons = loading && vaults.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-text">Treasury vaults</h1>
          <p className="mt-1 max-w-2xl text-[14px] leading-relaxed text-muted">
            Read access is permissionless — anyone can inspect a vault. Creating vaults, opening streams
            and changing policy require a connected authority key.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => void refresh()} disabled={loading}>
            Refresh
          </Button>
          <Button onClick={() => setDialogOpen(true)}>Create vault</Button>
        </div>
      </div>

      {protocol ? <ProtocolStats protocol={protocol} vaultCount={vaults.length} /> : null}

      {error ? <ErrorNote onRetry={() => void refresh()}>{error}</ErrorNote> : null}

      {!connected ? (
        <Notice tone="info">
          You are viewing as an observer. <ConnectButton size="sm" /> to open streams and change policy —
          every screen still renders in full.
        </Notice>
      ) : null}

      {showSkeletons ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((key) => (
            <div key={key} className="card p-5">
              <Skeleton className="h-8 w-40" />
              <div className="mt-5 grid grid-cols-3 gap-4">
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
              </div>
              <Skeleton className="mt-5 h-2 w-full" />
            </div>
          ))}
        </div>
      ) : vaults.length === 0 ? (
        <EmptyState
          title="No vaults on this cluster yet"
          description="Create the first vault to start streaming from a program-owned account instead of a hot key."
          action={<Button onClick={() => setDialogOpen(true)}>Create vault</Button>}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {vaults.map((vault) => (
            <VaultCard key={vault.address} vault={vault} />
          ))}
        </div>
      )}

      <CreateVaultDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onCreate={createVault}
      />
    </div>
  );
}
