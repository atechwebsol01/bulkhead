"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorNote, Skeleton } from "@/components/ui/Feedback";
import { StatCell, StatStrip } from "@/components/ui/Stat";
import { Address } from "@/components/ui/Address";
import { Amount } from "@/components/ui/Amount";
import { buttonClasses } from "@/components/ui/Button";
import { formatDuration } from "@/lib/format";
import { symbolForMint } from "@/lib/mints";
import { resolveRole, useAllowlist, useBulkhead, type StreamView } from "@/lib/bulkhead";
import { AllowlistManager } from "./AllowlistManager";
import { GuardianControls } from "./GuardianControls";
import { PolicyPanel } from "./PolicyPanel";
import { StreamsPanel } from "./StreamsPanel";
import { TreasuryPanel } from "./TreasuryPanel";

export function VaultDetail({ address }: { address: string }) {
  const bulkhead = useBulkhead();
  const {
    vaults,
    loading,
    error,
    walletAddress,
    streams: fetchStreams,
    refresh,
    ...mutations
  } = bulkhead;

  const [streams, setStreams] = useState<StreamView[]>([]);
  const [streamsLoading, setStreamsLoading] = useState(true);
  const allowlist = useAllowlist(address);

  const vault = useMemo(
    () => vaults.find((candidate) => candidate.address === address) ?? null,
    [vaults, address],
  );
  const role = resolveRole(vault, walletAddress);
  const symbol = vault ? symbolForMint(vault.mint) : undefined;

  const reloadStreams = useCallback(async () => {
    setStreamsLoading(true);
    try {
      const next = await fetchStreams(address);
      setStreams(next);
    } finally {
      setStreamsLoading(false);
    }
  }, [fetchStreams, address]);

  useEffect(() => {
    void reloadStreams();
    void allowlist.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadStreams, address, vault?.outstanding, vault?.totalStreamed, vault?.frozen, vault?.paused]);

  async function afterMutation<T>(fn: () => Promise<T>): Promise<T> {
    const result = await fn();
    await reloadStreams();
    await allowlist.refresh();
    return result;
  }

  if (loading && !vault) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-28 w-full" />
        <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
          <Skeleton className="h-80 w-full" />
          <div className="flex flex-col gap-4">
            <Skeleton className="h-56 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (!vault) {
    return (
      <div className="flex flex-col gap-6">
        <Link href="/app" className={buttonClasses("ghost", "sm", "self-start")}>
          ← All vaults
        </Link>
        {error ? <ErrorNote onRetry={() => void refresh()}>{error}</ErrorNote> : null}
        <EmptyState
          title="Vault not found"
          description={`No vault account is readable at ${address} on this cluster.`}
          action={
            <Link href="/app" className={buttonClasses("primary", "sm")}>
              Back to dashboard
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Link href="/app" className={buttonClasses("ghost", "sm", "self-start")}>
        ← All vaults
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-text">
              {symbol ? `${symbol} vault` : "Token vault"}
            </h1>
            {vault.frozen ? (
              <Badge tone="danger" dot>
                Frozen by guardian
              </Badge>
            ) : vault.paused ? (
              <Badge tone="warn" dot>
                Wind-down
              </Badge>
            ) : (
              <Badge tone="success" dot>
                Active
              </Badge>
            )}
            <Badge tone="neutral">
              {role === "observer" ? "observer" : `signed as ${role}`}
            </Badge>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1">
            <Address value={vault.address} full label="vault" />
            <Address value={vault.authority} label="authority" />
            <Address value={vault.guardian} label="guardian" />
          </div>
        </div>
      </div>

      {error ? <ErrorNote onRetry={() => void refresh()}>{error}</ErrorNote> : null}

      <StatStrip className="lg:grid-cols-5">
        <StatCell
          label="Available"
          value={<Amount value={vault.available} decimals={vault.mintDecimals} symbol={symbol} />}
          hint="free to allocate"
        />
        <StatCell
          label="Committed"
          value={<Amount value={vault.outstanding} decimals={vault.mintDecimals} symbol={symbol} />}
          hint={`${vault.activeStreams.toString()} active`}
        />
        <StatCell
          label="Lifetime deposited"
          value={<Amount value={vault.totalDeposited} decimals={vault.mintDecimals} symbol={symbol} />}
        />
        <StatCell
          label="Lifetime streamed"
          value={<Amount value={vault.totalStreamed} decimals={vault.mintDecimals} symbol={symbol} />}
        />
        <StatCell
          label="Spent this epoch"
          value={<Amount value={vault.epochSpent} decimals={vault.mintDecimals} symbol={symbol} />}
          hint={
            vault.policy.perEpochCap > 0n
              ? `cap ${formatDuration(vault.policy.epochSeconds)} window`
              : "no epoch cap"
          }
        />
      </StatStrip>

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr] lg:items-start">
        <StreamsPanel
          vault={vault}
          role={role}
          streams={streams}
          loading={streamsLoading}
          onRefresh={async () => {
            await reloadStreams();
          }}
          actions={{
            createStream: (args) => afterMutation(() => mutations.createStream(args)),
            activateStream: (s) => afterMutation(() => mutations.activateStream(s)),
            withdrawStream: (s) => afterMutation(() => mutations.withdrawStream(s)),
            cancelStream: (s) => afterMutation(() => mutations.cancelStream(s)),
            closeStream: (s) => afterMutation(() => mutations.closeStream(s)),
            transferStream: (s, r) => afterMutation(() => mutations.transferStream(s, r)),
          }}
        />

        <div className="flex flex-col gap-4">
          <PolicyPanel
            vault={vault}
            role={role}
            onUpdate={(policy) => afterMutation(() => mutations.updatePolicy(vault.address, policy))}
          />
          <GuardianControls
            vault={vault}
            role={role}
            onSetPaused={(paused) => afterMutation(() => mutations.setPaused(vault.address, paused))}
            onSetFrozen={(frozen) => afterMutation(() => mutations.setFrozen(vault.address, frozen))}
            onSetGuardian={(guardian) => afterMutation(() => mutations.setGuardian(vault.address, guardian))}
          />
          <TreasuryPanel
            vault={vault}
            role={role}
            onFund={(amount) => afterMutation(() => mutations.fundVault(vault.address, amount))}
            onWithdraw={(amount) => afterMutation(() => mutations.withdrawUnallocated(vault.address, amount))}
          />
          <AllowlistManager
            vault={vault}
            role={role}
            recipients={allowlist.recipients}
            onSetAllowed={(recipient, allowed) =>
              afterMutation(() => mutations.setRecipientAllowed(vault.address, recipient, allowed))
            }
            onChanged={() => void allowlist.refresh()}
          />
        </div>
      </div>
    </div>
  );
}
