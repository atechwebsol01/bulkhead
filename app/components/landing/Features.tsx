import type { ReactNode } from "react";
import { Section, SectionHeading } from "@/components/MarketingShell";

function Icon({ children }: { children: ReactNode }) {
  return (
    <span className="grid h-9 w-9 place-items-center rounded-[9px] border border-border bg-surface-2 text-accent">
      {children}
    </span>
  );
}

const FEATURES = [
  {
    title: "Per-second streams",
    body: "A stream vests linearly between start and end with an optional cliff. Recipients withdraw whatever has vested at any moment; no payroll calendar, no batching, no off-chain job.",
    icon: (
      <path d="M3 15h3l2-8 3 12 2.5-9L16 15h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    ),
  },
  {
    title: "Spend firewall",
    body: "Every stream is checked against a per-stream cap, a per-epoch cap and a total commitment ceiling before it can be created. Policy is evaluated on-chain, not by a server you have to trust.",
    icon: (
      <>
        <path d="M12 3l7 3v5.5c0 4.2-2.9 7.4-7 8.5-4.1-1.1-7-4.3-7-8.5V6l7-3z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M9 12l2 2 4-4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  {
    title: "Timelock and guardian",
    body: "New streams wait out a configurable timelock before they can activate. A guardian key, separate from the authority, can freeze the vault during that window and stop the bleed.",
    icon: (
      <>
        <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.5" />
        <path d="M12 8v4.5l3 2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  {
    title: "Recipient allow-lists",
    body: "Optionally restrict a vault to an approved set of recipients. An attacker who takes the authority key cannot redirect payroll to an address they control without first adding it — which is itself an observable, guardian-triggering event.",
    icon: (
      <>
        <path d="M4 6h16M4 12h10M4 18h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="17.5" cy="15.5" r="2.5" stroke="currentColor" strokeWidth="1.5" />
      </>
    ),
  },
  {
    title: "Token-2022 aware",
    body: "Vault accounting uses the token account's real post-transfer balance, so Token-2022 transfer fees and transfer hooks cannot desynchronise what the vault thinks it holds from what it actually holds.",
    icon: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="3.5" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 12h8M12 8v8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </>
    ),
  },
  {
    title: "Non-custodial",
    body: "The vault is a program-derived account owned by the Bulkhead program. No upgrade admin can move your tokens, and no Bulkhead-operated server ever holds a key. You can cancel every stream and withdraw the remainder at any time.",
    icon: (
      <>
        <rect x="5" y="10.5" width="14" height="9" rx="2" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8.5 10.5V8a3.5 3.5 0 017 0v2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </>
    ),
  },
];

export function Features() {
  return (
    <Section id="features" className="border-b border-border py-20">
      <SectionHeading
        eyebrow="Features"
        title="Everything a treasury needs to pay people safely"
        description="Nothing here is novel cryptography. It is ordinary mechanism applied where treasuries currently have none."
      />

      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((feature) => (
          <article key={feature.title} className="card flex flex-col p-5">
            <Icon>
              <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" aria-hidden>
                {feature.icon}
              </svg>
            </Icon>
            <h3 className="mt-4 text-[15px] font-semibold tracking-[-0.01em] text-text">
              {feature.title}
            </h3>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">{feature.body}</p>
          </article>
        ))}
      </div>
    </Section>
  );
}
