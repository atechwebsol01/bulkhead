"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ErrorNote, Notice, Spinner } from "@/components/ui/Feedback";
import { Modal } from "@/components/ui/Modal";
import { Field, Input } from "@/components/ui/Field";
import { Address } from "@/components/ui/Address";
import { Badge } from "@/components/ui/Badge";
import { isLikelyBase58Address } from "@/lib/mints";
import type { VaultView, ViewerRole } from "@/lib/bulkhead";

/**
 * Containment controls. Deliberately asymmetric: the guardian can only freeze
 * and unfreeze, the authority can only pause (wind-down) and rotate the
 * guardian. Neither role can move funds from here — those actions live on the
 * stream rows and in the treasury panel.
 */
export function GuardianControls({
  vault,
  role,
  onSetPaused,
  onSetFrozen,
  onSetGuardian,
}: {
  vault: VaultView;
  role: ViewerRole;
  onSetPaused: (paused: boolean) => Promise<void>;
  onSetFrozen: (frozen: boolean) => Promise<void>;
  onSetGuardian: (guardian: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardianOpen, setGuardianOpen] = useState(false);
  const [guardianDraft, setGuardianDraft] = useState("");
  const [guardianError, setGuardianError] = useState<string | null>(null);

  const canGuard = role === "guardian" || role === "authority";
  const canAuthor = role === "authority";

  async function run(key: string, action: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The transaction failed.");
    } finally {
      setBusy(null);
    }
  }

  async function submitGuardian() {
    if (!isLikelyBase58Address(guardianDraft)) {
      setGuardianError("Enter a valid Solana address.");
      return;
    }
    setGuardianError(null);
    try {
      await run("guardian", () => onSetGuardian(guardianDraft.trim()));
      setGuardianOpen(false);
      setGuardianDraft("");
    } catch {
      /* handled in run */
    }
  }

  return (
    <Card>
      <CardHeader
        title="Containment"
        description="The freeze is the last line of defence. It stops new streams but never blocks a recipient from withdrawing what already vested."
        actions={
          vault.frozen ? (
            <Badge tone="danger" dot>
              Frozen
            </Badge>
          ) : vault.paused ? (
            <Badge tone="warn" dot>
              Wind-down
            </Badge>
          ) : (
            <Badge tone="success" dot>
              Normal
            </Badge>
          )
        }
      />

      <div className="flex flex-col gap-4 px-5 py-4">
        {error ? <ErrorNote>{error}</ErrorNote> : null}

        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-[13px] font-medium text-text">Guardian</p>
            <Address value={vault.guardian} />
          </div>
          {canAuthor ? (
            <Button variant="secondary" size="sm" onClick={() => setGuardianOpen(true)}>
              Rotate
            </Button>
          ) : (
            <span className="text-[11px] text-faint">authority only</span>
          )}
        </div>

        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          <Button
            variant={vault.frozen ? "secondary" : "danger"}
            size="sm"
            disabled={!canGuard || busy !== null}
            onClick={() => void run("frozen", () => onSetFrozen(!vault.frozen))}
            title={canGuard ? undefined : "Only the guardian or authority can freeze"}
          >
            {busy === "frozen" ? <Spinner className="h-3.5 w-3.5" /> : null}
            {vault.frozen ? "Unfreeze vault" : "Freeze vault"}
          </Button>

          <Button
            variant="secondary"
            size="sm"
            disabled={!canAuthor || busy !== null}
            onClick={() => void run("paused", () => onSetPaused(!vault.paused))}
            title={canAuthor ? undefined : "Only the authority can pause"}
          >
            {busy === "paused" ? <Spinner className="h-3.5 w-3.5" /> : null}
            {vault.paused ? "Resume streams" : "Pause new streams"}
          </Button>
        </div>

        {!canGuard ? (
          <Notice tone="info">
            You are signed in as an observer. Freeze and pause are disabled — connect the guardian or
            authority key to use them.
          </Notice>
        ) : null}
      </div>

      <Modal
        open={guardianOpen}
        onClose={() => setGuardianOpen(false)}
        title="Rotate guardian"
        description="The guardian can freeze and unfreeze this vault, and nothing else. Rotation takes effect immediately."
        footer={
          <>
            <Button variant="ghost" onClick={() => setGuardianOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitGuardian} disabled={busy === "guardian"}>
              {busy === "guardian" ? <Spinner className="h-3.5 w-3.5" /> : null}
              Set guardian
            </Button>
          </>
        }
      >
        <Field label="New guardian address" error={guardianError}>
          <Input
            mono
            value={guardianDraft}
            onChange={(e) => setGuardianDraft(e.target.value)}
            placeholder="Base58 address"
            aria-invalid={Boolean(guardianError)}
          />
        </Field>
      </Modal>
    </Card>
  );
}
