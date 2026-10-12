"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ErrorNote, Spinner } from "@/components/ui/Feedback";
import { Modal } from "@/components/ui/Modal";
import { formatAmount, formatDuration } from "@/lib/format";
import { symbolForMint } from "@/lib/mints";
import type { PolicyView, VaultView, ViewerRole } from "@/lib/bulkhead";
import { PolicyEditor } from "./PolicyEditor";
import { draftFromPolicy, toPolicyView, type DraftErrors, type PolicyDraft } from "./policy-draft";

function capLabel(value: bigint, decimals: number, symbol?: string): string {
  if (value === 0n) return "Unlimited";
  return formatAmount(value, decimals, { symbol });
}

export function PolicyPanel({
  vault,
  role,
  onUpdate,
}: {
  vault: VaultView;
  role: ViewerRole;
  onUpdate: (policy: PolicyView) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<PolicyDraft>(() => draftFromPolicy(vault.policy, vault.mintDecimals));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const policy = vault.policy;
  const symbol = symbolForMint(vault.mint);

  function openDialog() {
    setDraft(draftFromPolicy(vault.policy, vault.mintDecimals));
    setErrors({});
    setSubmitError(null);
    setOpen(true);
  }

  async function submit() {
    const { policy: next, errors: nextErrors } = toPolicyView(draft, vault.mintDecimals);
    setErrors(nextErrors);
    if (!next) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onUpdate(next);
      setOpen(false);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Could not update policy.");
    } finally {
      setSubmitting(false);
    }
  }

  const rows: Array<{ label: string; value: string; hint?: string }> = [
    { label: "Per-stream cap", value: capLabel(policy.maxStreamAmount, vault.mintDecimals, symbol) },
    { label: "Total commitment", value: capLabel(policy.maxTotalCommitment, vault.mintDecimals, symbol) },
    { label: "Per-epoch cap", value: capLabel(policy.perEpochCap, vault.mintDecimals, symbol) },
    { label: "Epoch length", value: formatDuration(policy.epochSeconds) },
    {
      label: "Stream duration",
      value:
        `${policy.minStreamDuration > 0n ? formatDuration(policy.minStreamDuration) : "none"} – ` +
        `${policy.maxStreamDuration > 0n ? formatDuration(policy.maxStreamDuration) : "none"}`,
    },
    {
      label: "Activation timelock",
      value: policy.timelockSeconds > 0n ? formatDuration(policy.timelockSeconds) : "none (instant)",
      hint: policy.timelockSeconds > 0n ? "guardian window" : "no reaction window",
    },
    {
      label: "Recipient allow-list",
      value: policy.requireAllowlist ? "Required" : "Not required",
    },
  ];

  return (
    <Card>
      <CardHeader
        title="Spend firewall"
        description="Enforced on-chain for every stream the authority opens."
        actions={
          role === "authority" ? (
            <Button variant="secondary" size="sm" onClick={openDialog}>
              Edit policy
            </Button>
          ) : (
            <span className="text-[12px] text-faint">Authority only</span>
          )
        }
      />

      <dl className="divide-y divide-border">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-4 px-5 py-3">
            <dt className="text-[13px] text-muted">
              {row.label}
              {row.hint ? <span className="ml-2 text-[11px] text-faint">{row.hint}</span> : null}
            </dt>
            <dd className="num text-[13px] font-medium text-text">{row.value}</dd>
          </div>
        ))}
      </dl>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title="Update policy"
        description="Changes apply to streams created after this transaction. Existing streams keep the terms they were created under."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={submitting}>
              {submitting ? <Spinner className="h-3.5 w-3.5" /> : null}
              Save policy
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {submitError ? <ErrorNote>{submitError}</ErrorNote> : null}
          <PolicyEditor
            draft={draft}
            onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
            errors={errors}
            symbol={symbol}
          />
        </div>
      </Modal>
    </Card>
  );
}
