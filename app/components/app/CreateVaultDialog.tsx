"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui/Field";
import { ErrorNote, Notice, Spinner } from "@/components/ui/Feedback";
import { Address } from "@/components/ui/Address";
import { decimalsForMint, isLikelyBase58Address, MINT_PRESETS, symbolForMint } from "@/lib/mints";
import type { PolicyView } from "@/lib/bulkhead";
import { PolicyEditor } from "./PolicyEditor";
import { emptyDraft, toPolicyView, type DraftErrors, type PolicyDraft } from "./policy-draft";

const CUSTOM = "__custom__";

export function CreateVaultDialog({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (policy: PolicyView, guardian: string, mint: string) => Promise<string>;
}) {
  const [mintChoice, setMintChoice] = useState(MINT_PRESETS[0]?.address ?? CUSTOM);
  const [customMint, setCustomMint] = useState("");
  const [guardian, setGuardian] = useState("");
  const [draft, setDraft] = useState<PolicyDraft>(emptyDraft);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [guardianError, setGuardianError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const router = useRouter();

  const mint = mintChoice === CUSTOM ? customMint.trim() : mintChoice;
  const decimals = decimalsForMint(mint);
  const symbol = symbolForMint(mint) ?? `mint ${mint.slice(0, 4)}…`;

  function reset() {
    setMintChoice(MINT_PRESETS[0]?.address ?? CUSTOM);
    setCustomMint("");
    setGuardian("");
    setDraft(emptyDraft());
    setErrors({});
    setGuardianError(null);
    setSubmitError(null);
    setCreated(null);
  }

  function close() {
    reset();
    onClose();
  }

  async function onSubmit() {
    setSubmitError(null);

    if (!isLikelyBase58Address(guardian)) {
      setGuardianError("Enter a valid Solana address (base58, 32–44 characters).");
    } else {
      setGuardianError(null);
    }

    if (mintChoice === CUSTOM && !isLikelyBase58Address(customMint)) {
      setSubmitError("Enter a valid mint address, or choose one of the listed mints.");
      return;
    }

    const { policy, errors: policyErrors } = toPolicyView(draft, decimals);
    setErrors(policyErrors);
    if (!policy || guardianError || !isLikelyBase58Address(guardian)) return;

    setSubmitting(true);
    try {
      const address = await onCreate(policy, guardian.trim(), mint);
      setCreated(address);
      setDraft(emptyDraft());
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Could not create the vault.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title={created ? "Vault created" : "Create a vault"}
      description={
        created
          ? "The vault is owned by the Bulkhead program. Fund it, then open streams."
          : "Set the spend firewall before the first deposit. These limits are enforced on-chain for every stream the authority opens."
      }
      footer={
        created ? (
          <>
            <Button variant="secondary" onClick={close}>
              Done
            </Button>
            <Button
              onClick={() => {
                router.push(`/app/vault/${created}`);
              }}
            >
              Open vault
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={close} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={onSubmit} disabled={submitting}>
              {submitting ? <Spinner className="h-3.5 w-3.5" /> : null}
              Create vault
            </Button>
          </>
        )
      }
    >
      {created ? (
        <div className="flex flex-col gap-3">
          <Notice tone="info" title="Vault address">
            <Address value={created} full />
          </Notice>
          <p className="text-[13px] leading-relaxed text-muted">
            The vault starts with no funds. Deposit tokens and add recipients to the allow-list if the
            policy requires it before creating any stream.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {submitError ? <ErrorNote>{submitError}</ErrorNote> : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Token mint"
              hint="Classic SPL and Token-2022 mints are both supported."
            >
              <Select value={mintChoice} onChange={(e) => setMintChoice(e.target.value)}>
                {MINT_PRESETS.map((preset) => (
                  <option key={preset.address} value={preset.address}>
                    {preset.symbol} · {preset.address.slice(0, 4)}…{preset.address.slice(-4)} · {preset.decimals}dp
                  </option>
                ))}
                <option value={CUSTOM}>Other mint address…</option>
              </Select>
            </Field>

            <Field
              label="Guardian address"
              hint="An independent key that can only freeze and unfreeze. Not the authority."
              error={guardianError}
            >
              <Input
                mono
                value={guardian}
                onChange={(e) => setGuardian(e.target.value)}
                placeholder="Base58 address"
                aria-invalid={Boolean(guardianError)}
              />
            </Field>
          </div>

          {mintChoice === CUSTOM ? (
            <Field label="Custom mint address" hint="Decimals default to 6 when the mint is unknown.">
              <Input
                mono
                value={customMint}
                onChange={(e) => setCustomMint(e.target.value)}
                placeholder="Base58 mint address"
              />
            </Field>
          ) : null}

          <PolicyEditor
            draft={draft}
            onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
            errors={errors}
            symbol={symbol}
          />
        </div>
      )}
    </Modal>
  );
}
