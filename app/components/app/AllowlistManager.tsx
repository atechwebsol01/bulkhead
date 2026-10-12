"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ErrorNote, Notice, Spinner } from "@/components/ui/Feedback";
import { Field, Input } from "@/components/ui/Field";
import { Address } from "@/components/ui/Address";
import { Badge } from "@/components/ui/Badge";
import { isLikelyBase58Address } from "@/lib/mints";
import type { VaultView, ViewerRole } from "@/lib/bulkhead";

export function AllowlistManager({
  vault,
  role,
  recipients,
  onSetAllowed,
  onChanged,
}: {
  vault: VaultView;
  role: ViewerRole;
  recipients: string[];
  onSetAllowed: (recipient: string, allowed: boolean) => Promise<void>;
  onChanged: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const canEdit = role === "authority";

  async function add() {
    const value = draft.trim();
    if (!isLikelyBase58Address(value)) {
      setError("Enter a valid Solana address.");
      return;
    }
    if (recipients.includes(value)) {
      setError("That address is already allow-listed.");
      return;
    }
    setBusy("add");
    setError(null);
    try {
      await onSetAllowed(value, true);
      setDraft("");
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update the allow-list.");
    } finally {
      setBusy(null);
    }
  }

  async function remove(recipient: string) {
    setBusy(recipient);
    setError(null);
    try {
      await onSetAllowed(recipient, false);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update the allow-list.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Recipient allow-list"
        description="When required by policy, streams can only be opened to these addresses. Adding an address is itself an observable event a guardian can react to."
        actions={
          <Badge tone={vault.policy.requireAllowlist ? "accent" : "neutral"}>
            {vault.policy.requireAllowlist ? "Required" : "Optional"}
          </Badge>
        }
      />

      <div className="flex flex-col gap-4 px-5 py-4">
        {error ? <ErrorNote>{error}</ErrorNote> : null}

        {!vault.policy.requireAllowlist ? (
          <Notice tone="info">
            This policy does not require an allow-list. Entries here are still enforced if you enable the
            requirement later.
          </Notice>
        ) : null}

        {recipients.length === 0 ? (
          <p className="text-[13px] text-muted">
            No recipients approved yet.
            {vault.policy.requireAllowlist ? " Streams cannot be created until one is added." : ""}
          </p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-[var(--radius-control)] border border-border">
            {recipients.map((recipient) => (
              <li key={recipient} className="flex items-center justify-between gap-3 bg-surface-2/50 px-3 py-2.5">
                <Address value={recipient} />
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!canEdit || busy !== null}
                  onClick={() => void remove(recipient)}
                >
                  {busy === recipient ? <Spinner className="h-3.5 w-3.5" /> : null}
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}

        {canEdit ? (
          <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end">
            <Field label="Add recipient" className="flex-1">
              <Input
                mono
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Base58 address"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void add();
                  }
                }}
              />
            </Field>
            <Button onClick={add} disabled={busy !== null} className="sm:mb-0">
              {busy === "add" ? <Spinner className="h-3.5 w-3.5" /> : null}
              Add
            </Button>
          </div>
        ) : (
          <Notice tone="info">Connect the authority key to change allow-listed recipients.</Notice>
        )}
      </div>
    </Card>
  );
}
