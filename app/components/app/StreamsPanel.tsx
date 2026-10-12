"use client";

import { useState } from "react";
import { Badge, type Tone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Field";
import { ErrorNote, EmptyState, Skeleton, Spinner } from "@/components/ui/Feedback";
import { Modal } from "@/components/ui/Modal";
import { Address } from "@/components/ui/Address";
import { Amount } from "@/components/ui/Amount";
import { formatDuration, formatPercent, formatTimestamp, ratio } from "@/lib/format";
import { isLikelyBase58Address, symbolForMint } from "@/lib/mints";
import { unixNowSeconds } from "@/lib/datetime";
import type { CreateStreamArgs, StreamView, VaultView, ViewerRole } from "@/lib/bulkhead";
import { CreateStreamDialog } from "./CreateStreamDialog";
import { StreamActions, type StreamAction } from "./StreamActions";

const STATE_TONE: Record<StreamView["state"], Tone> = {
  pending: "warn",
  active: "success",
  completed: "neutral",
  cancelled: "danger",
};

function windowLabel(stream: StreamView, now: bigint): string {
  if (stream.state === "pending") {
    const remaining = stream.executableAt - now;
    return remaining > 0n ? `activates in ${formatDuration(remaining)}` : "timelock elapsed";
  }
  if (stream.state === "active") {
    const remaining = stream.endTs - now;
    return remaining > 0n ? `${formatDuration(remaining)} left` : "fully vested";
  }
  if (stream.state === "cancelled") return "accrual stopped";
  return "complete";
}

export function StreamsPanel({
  vault,
  role,
  streams,
  loading,
  actions,
  onRefresh,
}: {
  vault: VaultView;
  role: ViewerRole;
  streams: StreamView[];
  loading: boolean;
  actions: {
    createStream: (args: CreateStreamArgs) => Promise<string>;
    activateStream: (stream: string) => Promise<void>;
    withdrawStream: (stream: string) => Promise<void>;
    cancelStream: (stream: string) => Promise<void>;
    closeStream: (stream: string) => Promise<void>;
    transferStream: (stream: string, recipient: string) => Promise<void>;
  };
  onRefresh: () => Promise<void>;
}) {
  const now = unixNowSeconds();
  const symbol = symbolForMint(vault.mint);
  const [createOpen, setCreateOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState<StreamView | null>(null);
  const [transferRecipient, setTransferRecipient] = useState("");
  const [transferError, setTransferError] = useState<string | null>(null);
  const [busy, setBusy] = useState<{ stream: string; action: StreamAction } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isAuthority = role === "authority";
  const canCreate = isAuthority && !vault.frozen && !vault.paused;

  async function run(stream: string, action: StreamAction, fn: () => Promise<void>) {
    setBusy({ stream, action });
    setError(null);
    try {
      await fn();
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The transaction failed.");
    } finally {
      setBusy(null);
    }
  }

  function handleAction(stream: StreamView, action: StreamAction) {
    switch (action) {
      case "withdraw":
        void run(stream.address, action, () => actions.withdrawStream(stream.address));
        break;
      case "activate":
        void run(stream.address, action, () => actions.activateStream(stream.address));
        break;
      case "cancel":
        void run(stream.address, action, () => actions.cancelStream(stream.address));
        break;
      case "close":
        void run(stream.address, action, () => actions.closeStream(stream.address));
        break;
      case "transfer":
        setTransferTarget(stream);
        setTransferRecipient(stream.recipient);
        setTransferError(null);
        break;
    }
  }

  async function submitTransfer() {
    if (!transferTarget) return;
    if (!isLikelyBase58Address(transferRecipient)) {
      setTransferError("Enter a valid Solana address.");
      return;
    }
    await run(transferTarget.address, "transfer", () =>
      actions.transferStream(transferTarget.address, transferRecipient.trim()),
    );
    setTransferTarget(null);
  }

  function renderActions(stream: StreamView) {
    return (
      <StreamActions
        stream={stream}
        role={role}
        busy={busy?.stream === stream.address ? busy.action : null}
        onAction={(action) => handleAction(stream, action)}
      />
    );
  }

  return (
    <Card>
      <CardHeader
        title="Streams"
        description="Each row is a program account. The recipient can withdraw vested funds at any time."
        actions={
          <Button size="sm" onClick={() => setCreateOpen(true)} disabled={!canCreate}>
            Create stream
          </Button>
        }
      />

      {error ? (
        <div className="px-5 pt-4">
          <ErrorNote>{error}</ErrorNote>
        </div>
      ) : null}

      {vault.frozen ? (
        <p className="px-5 pt-4 text-[12px] text-danger">
          Vault is frozen. Withdrawals of already-vested funds still work; nothing else does.
        </p>
      ) : null}
      {!isAuthority ? (
        <p className="px-5 pt-4 text-[12px] text-faint">
          Creating, activating and cancelling streams require the authority key.
        </p>
      ) : null}

      {loading && streams.length === 0 ? (
        <div className="flex flex-col gap-2 p-5">
          {[0, 1, 2, 3].map((key) => (
            <Skeleton key={key} className="h-12 w-full" />
          ))}
        </div>
      ) : streams.length === 0 ? (
        <div className="p-5">
          <EmptyState
            title="No streams yet"
            description="Open the first stream to start paying a contributor per second."
            action={
              canCreate ? (
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  Create stream
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-[0.08em] text-faint">
                  <th scope="col" className="px-5 py-3 font-medium">Recipient</th>
                  <th scope="col" className="px-4 py-3 font-medium">Amount</th>
                  <th scope="col" className="px-4 py-3 font-medium">Vested</th>
                  <th scope="col" className="px-4 py-3 font-medium">Claimable</th>
                  <th scope="col" className="px-4 py-3 font-medium">State</th>
                  <th scope="col" className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {streams.map((stream) => {
                  const vestedPct = ratio(stream.vested, stream.totalAmount);
                  return (
                    <tr key={stream.address} className="align-top transition-colors hover:bg-surface-2/40">
                      <td className="px-5 py-4">
                        <Address value={stream.recipient} />
                        <p className="mt-1 text-[11px] text-faint">{windowLabel(stream, now)}</p>
                      </td>
                      <td className="px-4 py-4">
                        <Amount value={stream.totalAmount} decimals={vault.mintDecimals} symbol={symbol} />
                      </td>
                      <td className="px-4 py-4">
                        <span className="num text-[13px] text-text">{formatPercent(vestedPct)}</span>
                        <div className="mt-1.5 h-1.5 w-24 overflow-hidden rounded-full bg-surface-3">
                          <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(vestedPct * 100, 1.5)}%` }} />
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <Amount value={stream.claimable} decimals={vault.mintDecimals} symbol={symbol} />
                        <p className="mt-1 text-[11px] text-faint">
                          withdrawn {formatPercent(ratio(stream.withdrawn, stream.totalAmount))}
                        </p>
                      </td>
                      <td className="px-4 py-4">
                        <Badge tone={STATE_TONE[stream.state]}>{stream.state}</Badge>
                        <p className="num mt-1.5 text-[11px] text-faint">ends {formatTimestamp(stream.endTs)}</p>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="flex justify-end">{renderActions(stream)}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <ul className="divide-y divide-border md:hidden">
            {streams.map((stream) => {
              const vestedPct = ratio(stream.vested, stream.totalAmount);
              return (
                <li key={stream.address} className="flex flex-col gap-3 px-5 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Address value={stream.recipient} />
                      <p className="mt-1 text-[11px] text-faint">{windowLabel(stream, now)}</p>
                    </div>
                    <Badge tone={STATE_TONE[stream.state]}>{stream.state}</Badge>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.08em] text-faint">Amount</p>
                      <Amount value={stream.totalAmount} decimals={vault.mintDecimals} symbol={symbol} className="mt-1" />
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.08em] text-faint">Vested</p>
                      <p className="num mt-1 text-[13px] text-text">{formatPercent(vestedPct)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.08em] text-faint">Claimable</p>
                      <Amount value={stream.claimable} decimals={vault.mintDecimals} symbol={symbol} className="mt-1" />
                    </div>
                  </div>

                  {renderActions(stream)}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <CreateStreamDialog
        vault={vault}
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          void onRefresh();
        }}
        onCreate={actions.createStream}
      />

      <Modal
        open={transferTarget !== null}
        onClose={() => setTransferTarget(null)}
        title="Transfer stream"
        description="Reassigns the recipient. Vault policy — including the allow-list — is re-checked before the transfer lands."
        footer={
          <>
            <Button variant="ghost" onClick={() => setTransferTarget(null)} disabled={busy !== null}>
              Cancel
            </Button>
            <Button onClick={submitTransfer} disabled={busy !== null}>
              {busy?.action === "transfer" ? <Spinner className="h-3.5 w-3.5" /> : null}
              Transfer
            </Button>
          </>
        }
      >
        <Field label="New recipient" error={transferError}>
          <Input
            mono
            value={transferRecipient}
            onChange={(e) => setTransferRecipient(e.target.value)}
            placeholder="Base58 address"
          />
        </Field>
      </Modal>
    </Card>
  );
}
