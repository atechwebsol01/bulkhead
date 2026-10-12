"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { AmountInput, Field } from "@/components/ui/Field";
import { ErrorNote, Notice, Spinner } from "@/components/ui/Feedback";
import { Modal } from "@/components/ui/Modal";
import { Address } from "@/components/ui/Address";
import { Amount } from "@/components/ui/Amount";
import { formatAmount, parseAmount } from "@/lib/format";
import { symbolForMint } from "@/lib/mints";
import type { VaultView, ViewerRole } from "@/lib/bulkhead";

type Mode = "deposit" | "withdraw" | null;

export function TreasuryPanel({
  vault,
  role,
  onFund,
  onWithdraw,
}: {
  vault: VaultView;
  role: ViewerRole;
  onFund: (amount: bigint) => Promise<void>;
  onWithdraw: (amount: bigint) => Promise<void>;
}) {
  const [mode, setMode] = useState<Mode>(null);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const symbol = symbolForMint(vault.mint);
  const canOperate = role === "authority";
  const parsed = amount.trim() === "" ? null : parseAmount(amount, vault.mintDecimals);

  function open(next: Exclude<Mode, null>) {
    setMode(next);
    setAmount("");
    setError(null);
  }

  async function submit() {
    if (parsed === null || parsed <= 0n) {
      setError("Enter an amount greater than zero.");
      return;
    }
    if (mode === "withdraw" && parsed > vault.available) {
      setError(
        `Only ${formatAmount(vault.available, vault.mintDecimals, { symbol })} is unallocated and withdrawable.`,
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (mode === "deposit") await onFund(parsed);
      else if (mode === "withdraw") await onWithdraw(parsed);
      setMode(null);
      setAmount("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The transaction failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Treasury"
        description="Deposits are permissionless. Withdrawing unallocated funds is an authority action and cannot touch committed balances."
      />

      <div className="flex flex-col gap-4 px-5 py-4">
        <dl className="grid grid-cols-2 gap-4">
          <div>
            <dt className="text-[11px] uppercase tracking-[0.08em] text-faint">Available</dt>
            <dd className="mt-1">
              <Amount value={vault.available} decimals={vault.mintDecimals} symbol={symbol} />
            </dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-[0.08em] text-faint">Committed</dt>
            <dd className="mt-1">
              <Amount value={vault.outstanding} decimals={vault.mintDecimals} symbol={symbol} />
            </dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-[0.08em] text-faint">Lifetime in</dt>
            <dd className="mt-1">
              <Amount value={vault.totalDeposited} decimals={vault.mintDecimals} symbol={symbol} />
            </dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-[0.08em] text-faint">Lifetime out</dt>
            <dd className="mt-1">
              <Amount value={vault.totalStreamed} decimals={vault.mintDecimals} symbol={symbol} />
            </dd>
          </div>
        </dl>

        <div className="border-t border-border pt-4">
          <p className="text-[11px] uppercase tracking-[0.08em] text-faint">Token account</p>
          <Address value={vault.tokenAccount} className="mt-1" />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => open("deposit")} disabled={!canOperate}>
            Deposit
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => open("withdraw")}
            disabled={!canOperate || vault.available === 0n}
          >
            Withdraw unallocated
          </Button>
        </div>

        {!canOperate ? (
          <Notice tone="info">Connect the authority key to deposit or withdraw.</Notice>
        ) : null}
      </div>

      <Modal
        open={mode !== null}
        onClose={() => setMode(null)}
        title={mode === "deposit" ? "Deposit into vault" : "Withdraw unallocated funds"}
        description={
          mode === "deposit"
            ? "Tokens move into the program-owned vault token account."
            : "Only funds not committed to a live stream can be withdrawn."
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setMode(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={busy}>
              {busy ? <Spinner className="h-3.5 w-3.5" /> : null}
              {mode === "deposit" ? "Deposit" : "Withdraw"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <Field label={`Amount${symbol ? ` (${symbol})` : ""}`}>
            <AmountInput
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              autoFocus
            />
          </Field>
          {mode === "withdraw" ? (
            <button
              type="button"
              className="self-start text-[12px] font-medium text-accent hover:text-accent-strong"
              onClick={() => setAmount(formatAmount(vault.available, vault.mintDecimals, { maxFractionDigits: vault.mintDecimals }))}
            >
              Use full available balance
            </button>
          ) : null}
        </div>
      </Modal>
    </Card>
  );
}
