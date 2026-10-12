import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Amount } from "@/components/ui/Amount";
import { Address } from "@/components/ui/Address";
import { formatPercent, ratio } from "@/lib/format";
import { symbolForMint } from "@/lib/mints";
import type { VaultView } from "@/lib/bulkhead";

export function VaultCard({ vault }: { vault: VaultView }) {
  const symbol = symbolForMint(vault.mint);
  const epochProgress = vault.policy.perEpochCap > 0n
    ? ratio(vault.epochSpent, vault.policy.perEpochCap)
    : 0;
  const hasEpochCap = vault.policy.perEpochCap > 0n;

  return (
    <Link
      href={`/app/vault/${vault.address}`}
      className="card group block p-5 transition-colors hover:border-border-strong focus-visible:outline-none"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent/15 text-[12px] font-semibold text-accent">
              {symbol ? symbol.slice(0, 2).toUpperCase() : "V"}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold text-text">
                {symbol ? `${symbol} vault` : "Token vault"}
              </p>
              <Address value={vault.address} />
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {vault.frozen ? (
            <Badge tone="danger" dot>
              Frozen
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
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-3 gap-4">
        <div>
          <dt className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Available</dt>
          <dd className="mt-1">
            <Amount value={vault.available} decimals={vault.mintDecimals} symbol={symbol} />
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Committed</dt>
          <dd className="mt-1">
            <Amount value={vault.outstanding} decimals={vault.mintDecimals} symbol={symbol} />
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Streams</dt>
          <dd className="num mt-1 text-[15px] font-semibold text-text">
            {vault.activeStreams.toString()}
            <span className="text-[12px] font-normal text-faint"> / {vault.streamCount.toString()}</span>
          </dd>
        </div>
      </dl>

      {hasEpochCap ? (
        <div className="mt-5">
          <div className="flex items-center justify-between text-[11px] text-faint">
            <span>Spent this epoch</span>
            <span className="num text-muted">{formatPercent(epochProgress)}</span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
            <div
              className={
                "h-full rounded-full " + (epochProgress > 0.85 ? "bg-warn" : "bg-accent")
              }
              style={{ width: `${Math.max(epochProgress * 100, 1.5)}%` }}
            />
          </div>
        </div>
      ) : (
        <p className="mt-5 text-[11px] text-faint">No per-epoch cap set — spend is unbounded per epoch.</p>
      )}
    </Link>
  );
}
