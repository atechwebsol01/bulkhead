"use client";

import { AmountInput, Checkbox, Field, Input } from "@/components/ui/Field";
import { describeDuration } from "@/lib/mints";
import type { DraftErrors, PolicyDraft } from "./policy-draft";

type NumericKey = Exclude<keyof PolicyDraft, "requireAllowlist">;

/**
 * The spend-firewall editor. Used both when creating a vault and when updating
 * one, so a policy looks and behaves identically in both places.
 */
export function PolicyEditor({
  draft,
  onChange,
  errors,
  symbol,
}: {
  draft: PolicyDraft;
  onChange: (patch: Partial<PolicyDraft>) => void;
  errors: DraftErrors;
  symbol?: string;
}) {
  const set = (key: NumericKey) => (value: string) => onChange({ [key]: value });
  const amountSuffix = symbol ? ` (${symbol})` : "";
  const safeSeconds = (raw: string): bigint => {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return 0n;
    try {
      return BigInt(trimmed);
    } catch {
      return 0n;
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-1 text-[12px] font-semibold uppercase tracking-[0.08em] text-faint">
          Amount caps
        </legend>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={`Per-stream cap${amountSuffix}`}
            hint="Largest single stream the authority can open. 0 means unlimited."
            error={errors.maxStreamAmount}
          >
            <AmountInput
              value={draft.maxStreamAmount}
              onChange={(e) => set("maxStreamAmount")(e.target.value)}
              placeholder="0"
              aria-invalid={Boolean(errors.maxStreamAmount)}
            />
          </Field>

          <Field
            label={`Total commitment cap${amountSuffix}`}
            hint="Ceiling on everything committed to live and pending streams. 0 means unlimited."
            error={errors.maxTotalCommitment}
          >
            <AmountInput
              value={draft.maxTotalCommitment}
              onChange={(e) => set("maxTotalCommitment")(e.target.value)}
              placeholder="0"
              aria-invalid={Boolean(errors.maxTotalCommitment)}
            />
          </Field>

          <Field
            label={`Per-epoch cap${amountSuffix}`}
            hint="Maximum total stream value that can be opened in one epoch. 0 means unlimited."
            error={errors.perEpochCap}
          >
            <AmountInput
              value={draft.perEpochCap}
              onChange={(e) => set("perEpochCap")(e.target.value)}
              placeholder="0"
              aria-invalid={Boolean(errors.perEpochCap)}
            />
          </Field>

          <Field
            label="Epoch length (seconds)"
            hint={`Rolling window for the per-epoch cap. Currently ${describeDuration(safeSeconds(draft.epochSeconds))}.`}
            error={errors.epochSeconds}
          >
            <Input
              mono
              inputMode="numeric"
              value={draft.epochSeconds}
              onChange={(e) => set("epochSeconds")(e.target.value)}
              aria-invalid={Boolean(errors.epochSeconds)}
            />
          </Field>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-1 text-[12px] font-semibold uppercase tracking-[0.08em] text-faint">
          Schedule bounds
        </legend>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Minimum stream duration (seconds)"
            hint={`Shortest schedule a stream may have. ${describeDuration(safeSeconds(draft.minStreamDuration))}.`}
            error={errors.minStreamDuration}
          >
            <Input
              mono
              inputMode="numeric"
              value={draft.minStreamDuration}
              onChange={(e) => set("minStreamDuration")(e.target.value)}
              aria-invalid={Boolean(errors.minStreamDuration)}
            />
          </Field>

          <Field
            label="Maximum stream duration (seconds)"
            hint={`Longest schedule a stream may have. ${describeDuration(safeSeconds(draft.maxStreamDuration))}. 0 means no maximum.`}
            error={errors.maxStreamDuration}
          >
            <Input
              mono
              inputMode="numeric"
              value={draft.maxStreamDuration}
              onChange={(e) => set("maxStreamDuration")(e.target.value)}
              aria-invalid={Boolean(errors.maxStreamDuration)}
            />
          </Field>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-1 text-[12px] font-semibold uppercase tracking-[0.08em] text-faint">
          Containment
        </legend>

        <Field
          label="Activation timelock (seconds)"
          hint={`New streams stay pending for this long before they can be activated. ${describeDuration(safeSeconds(draft.timelockSeconds))}. 0 activates instantly — not recommended.`}
          error={errors.timelockSeconds}
        >
          <Input
            mono
            inputMode="numeric"
            value={draft.timelockSeconds}
            onChange={(e) => set("timelockSeconds")(e.target.value)}
            aria-invalid={Boolean(errors.timelockSeconds)}
          />
        </Field>

        <Checkbox
          label="Require a recipient allow-list"
          description="When enabled, streams can only be opened to recipients the authority has explicitly approved. Blocks redirecting payroll to an attacker-controlled address."
          checked={draft.requireAllowlist}
          onChange={(e) => onChange({ requireAllowlist: e.target.checked })}
        />
      </fieldset>
    </div>
  );
}
