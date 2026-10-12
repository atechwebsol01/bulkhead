"use client";

import { useId, useState } from "react";
import { Section, SectionHeading } from "@/components/MarketingShell";
import { cn } from "@/components/ui/cn";

const QUESTIONS: Array<{ q: string; a: string }> = [
  {
    q: "Is Bulkhead a multisig?",
    a: "No. A multisig decides who can sign; Bulkhead decides what a signature is allowed to do over time. You can point a vault's authority at a Squads v4 multisig so custody stays behind your approval threshold, and Bulkhead supplies the continuous-payment and spend-cap layer on top.",
  },
  {
    q: "What exactly happens if the authority key leaks?",
    a: "The attacker can open streams, but only inside policy: within the per-stream cap, the per-epoch cap, the total commitment ceiling and the recipient allow-list. New streams are pending for the length of the timelock. A guardian who notices the pending stream can freeze the vault, after which nothing else can be created or moved. The attacker's maximum take is bounded by the caps you set — not by the balance.",
  },
  {
    q: "Can a guardian steal funds or redirect a stream?",
    a: "No. The guardian has exactly one power: freeze and unfreeze. It cannot create streams, cancel them, change recipients, change policy, or move unallocated funds. Freezing also does not block recipients from withdrawing what has already vested, because that money is theirs.",
  },
  {
    q: "Can I change the recipient of a stream?",
    a: "Yes, if the stream was created as cancellable/transferable. Transferring re-checks the vault policy, including the allow-list, so it cannot be used to route funds to a non-approved address. The accrued balance stays attached to the stream, not to the recipient.",
  },
  {
    q: "Which tokens can a vault hold?",
    a: "Classic SPL Token and Token-2022 mints. Vault accounting reads the token account's actual balance after every transfer, so Token-2022 transfer fees and transfer hooks are reflected exactly rather than assumed away.",
  },
  {
    q: "Does Bulkhead need a price oracle?",
    a: "No, by design. Caps are denominated in the vault's own token, so there is no Pyth feed to manipulate, no staleness window to reason about, and no third party that can silently move your spend limits.",
  },
  {
    q: "How does Bulkhead take a fee?",
    a: "A protocol fee in basis points is assessed when a stream is created, paid to a treasury account configured in the program. There is no fee on withdrawals and no fee on principal sitting in the vault. The current value is visible in the dashboard before you sign anything.",
  },
  {
    q: "Is it audited?",
    a: "Not yet. The devnet program is unaudited and the dashboard you are looking at runs against a deterministic mock. Read /security for the current posture before committing real treasury funds.",
  },
];

export function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  const baseId = useId();

  return (
    <Section id="faq" className="border-b border-border py-20">
      <SectionHeading
        eyebrow="FAQ"
        title="Questions that decide whether you use this"
        description="If something is missing here, it is probably in the docs or the threat model."
      />

      <div className="mt-10 max-w-3xl divide-y divide-border overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface">
        {QUESTIONS.map((item, index) => {
          const isOpen = open === index;
          const buttonId = `${baseId}-q-${index}`;
          const panelId = `${baseId}-a-${index}`;
          return (
            <div key={item.q}>
              <h3>
                <button
                  id={buttonId}
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => setOpen(isOpen ? null : index)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-surface-2"
                >
                  <span className="text-[14px] font-medium text-text">{item.q}</span>
                  <svg
                    viewBox="0 0 16 16"
                    className={cn(
                      "h-4 w-4 shrink-0 text-faint transition-transform",
                      isOpen && "rotate-45",
                    )}
                    fill="none"
                    aria-hidden
                  >
                    <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
              </h3>
              <div
                id={panelId}
                role="region"
                aria-labelledby={buttonId}
                hidden={!isOpen}
                className="px-5 pb-5"
              >
                <p className="max-w-2xl text-[13px] leading-relaxed text-muted">{item.a}</p>
              </div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}
