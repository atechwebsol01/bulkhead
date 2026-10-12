"use client";

import { useMemo, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { AmountInput, Checkbox, Field, Input } from "@/components/ui/Field";
import { ErrorNote, Notice, Spinner } from "@/components/ui/Feedback";
import { Amount } from "@/components/ui/Amount";
import { computeVested, useAllowlist, type CreateStreamArgs, type VaultView } from "@/lib/bulkhead";
import { fromDateTimeLocal, toDateTimeLocal, unixNowSeconds } from "@/lib/datetime";
import { formatAmount, formatDuration, parseAmount } from "@/lib/format";
import { isLikelyBase58Address, symbolForMint } from "@/lib/mints";

const DAY = 86_400n;

export function CreateStreamDialog({
  vault,
  open,
  onClose,
  onCreate,
}: {
  vault: VaultView;
  open: boolean;
  onClose: () => void;
  onCreate: (args: CreateStreamArgs) => Promise<string>;
}) {
  const symbol = symbolForMint(vault.mint);
  const now = unixNowSeconds();
  const { recipients: allowlist } = useAllowlist(vault.address);

  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [start, setStart] = useState(() => toDateTimeLocal(now));
  const [cliff, setCliff] = useState(() => toDateTimeLocal(now));
  const [end, setEnd] = useState(() => toDateTimeLocal(now + 90n * DAY));
  const [cancellable, setCancellable] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const startTs = fromDateTimeLocal(start);
  const cliffTs = fromDateTimeLocal(cliff);
  const endTs = fromDateTimeLocal(end);
  const totalAmount = amount.trim() === "" ? null : parseAmount(amount, vault.mintDecimals);

  const preview = useMemo(() => {
    if (totalAmount === null || totalAmount <= 0n || startTs === null || endTs === null || endTs <= startTs) {
      return null;
    }
    const duration = endTs - startTs;
    const ratePerDay = (totalAmount * DAY) / duration;
    const vestedNow = computeVested(
      {
        totalAmount,
        startTs,
        cliffTs: cliffTs ?? startTs,
        endTs,
        cancelled: false,
      },
      now,
    );
    return { duration, ratePerDay, vestedNow, at30d: computeVested({ totalAmount, startTs, cliffTs: cliffTs ?? startTs, endTs, cancelled: false }, startTs + 30n * DAY) };
  }, [totalAmount, startTs, cliffTs, endTs, now]);

  function reset() {
    setRecipient("");
    setAmount("");
    setStart(toDateTimeLocal(now));
    setCliff(toDateTimeLocal(now));
    setEnd(toDateTimeLocal(now + 90n * DAY));
    setCancellable(true);
    setErrors({});
    setSubmitError(null);
  }

  function close() {
    reset();
    onClose();
  }

  async function onSubmit() {
    setSubmitError(null);
    const next: Record<string, string> = {};
    const policy = vault.policy;

    if (!isLikelyBase58Address(recipient)) {
      next.recipient = "Enter a valid recipient address.";
    }
    if (totalAmount === null || totalAmount <= 0n) {
      next.amount = "Enter an amount greater than zero.";
    }
    if (startTs === null || endTs === null || cliffTs === null) {
      next.end = "Enter valid start, cliff and end times.";
    } else {
      if (endTs <= startTs) next.end = "End time must be after the start time.";
      if (cliffTs < startTs) next.cliff = "Cliff cannot precede the start time.";
      if (cliffTs > endTs) next.cliff = "Cliff cannot be after the end time.";
    }

    if (totalAmount !== null && totalAmount > 0n) {
      if (policy.maxStreamAmount > 0n && totalAmount > policy.maxStreamAmount) {
        next.amount = `Exceeds the per-stream cap of ${formatAmount(policy.maxStreamAmount, vault.mintDecimals, { symbol })}.`;
      }
      if (policy.maxTotalCommitment > 0n && vault.outstanding + totalAmount > policy.maxTotalCommitment) {
        next.amount = "Would exceed the vault's total commitment cap.";
      }
      if (policy.perEpochCap > 0n && vault.epochSpent + totalAmount > policy.perEpochCap) {
        next.amount = "Would exceed the per-epoch spend cap.";
      }
    }

    if (startTs !== null && endTs !== null && endTs > startTs) {
      const duration = endTs - startTs;
      if (policy.minStreamDuration > 0n && duration < policy.minStreamDuration) {
        next.end = `Duration is below the minimum of ${formatDuration(policy.minStreamDuration)}.`;
      }
      if (policy.maxStreamDuration > 0n && duration > policy.maxStreamDuration) {
        next.end = `Duration exceeds the maximum of ${formatDuration(policy.maxStreamDuration)}.`;
      }
    }

    if (policy.requireAllowlist && !allowlist.includes(recipient.trim())) {
      next.recipient = "Recipient is not on this vault's allow-list.";
    }

    setErrors(next);
    if (Object.keys(next).length > 0 || startTs === null || cliffTs === null || endTs === null || totalAmount === null) {
      return;
    }

    setSubmitting(true);
    try {
      await onCreate({
        vault: vault.address,
        recipient: recipient.trim(),
        totalAmount,
        startTs,
        cliffTs,
        endTs,
        cancellable,
      });
      reset();
      onClose();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Could not create the stream.");
    } finally {
      setSubmitting(false);
    }
  }

  const timelock = vault.policy.timelockSeconds;

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title="Create a stream"
      description="Funds vest linearly between start and end. Nothing is claimable before the cliff."
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={onSubmit} disabled={submitting}>
            {submitting ? <Spinner className="h-3.5 w-3.5" /> : null}
            Create stream
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {submitError ? <ErrorNote>{submitError}</ErrorNote> : null}
        {timelock > 0n ? (
          <Notice tone="info">
            This vault has a {formatDuration(timelock)} timelock. The stream will be created as{" "}
            <span className="font-medium text-text">pending</span> and cannot be activated or withdrawn
            from until the timelock elapses. A guardian can freeze the vault during that window.
          </Notice>
        ) : (
          <Notice tone="warn">
            This vault has no activation timelock. A new stream becomes live immediately, leaving the
            guardian no window to react.
          </Notice>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Recipient" error={errors.recipient}>
            <Input
              mono
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="Base58 address"
              aria-invalid={Boolean(errors.recipient)}
            />
          </Field>

          <Field
            label={`Total amount${symbol ? ` (${symbol})` : ""}`}
            hint={
              vault.available > 0n
                ? `Vault has ${formatAmount(vault.available, vault.mintDecimals, { symbol })} available`
                : "Vault has no unallocated funds"
            }
            error={errors.amount}
          >
            <AmountInput
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              aria-invalid={Boolean(errors.amount)}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Start" hint="Vesting begins here.">
            <Input mono type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="Cliff" hint="Nothing claimable before this." error={errors.cliff}>
            <Input mono type="datetime-local" value={cliff} onChange={(e) => setCliff(e.target.value)} />
          </Field>
          <Field label="End" hint="Fully vested." error={errors.end}>
            <Input mono type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>

        <Checkbox
          label="Cancellable and transferable"
          description="The authority may cancel the stream later; the recipient keeps everything already vested."
          checked={cancellable}
          onChange={(e) => setCancellable(e.target.checked)}
        />

        <div className="rounded-[var(--radius-control)] border border-border bg-surface-2/60 p-4">
          <h3 className="text-[12px] font-semibold uppercase tracking-[0.08em] text-faint">
            Accrual preview
          </h3>
          {preview ? (
            <dl className="mt-3 grid gap-4 sm:grid-cols-3">
              <div>
                <dt className="text-[11px] text-faint">Vests per day</dt>
                <dd className="mt-1">
                  <Amount value={preview.ratePerDay} decimals={vault.mintDecimals} symbol={symbol} />
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-faint">Claimable today</dt>
                <dd className="mt-1">
                  <Amount value={preview.vestedNow} decimals={vault.mintDecimals} symbol={symbol} />
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-faint">Claimable at +30d</dt>
                <dd className="mt-1">
                  <Amount value={preview.at30d} decimals={vault.mintDecimals} symbol={symbol} />
                </dd>
              </div>
            </dl>
          ) : (
            <p className="mt-2 text-[13px] text-muted">
              Enter an amount and a valid window to see how the stream accrues.
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
