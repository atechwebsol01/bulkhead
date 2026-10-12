import { Section, SectionHeading } from "@/components/MarketingShell";

const STEPS = [
  {
    n: "01",
    title: "A capped stream is created",
    body: "The compromised length key can only open streams that satisfy policy: within the per-stream cap, the per-epoch cap, the allow-list and the total commitment ceiling. It cannot move existing funds.",
    tone: "accent" as const,
  },
  {
    n: "02",
    title: "The stream sits in its timelock",
    body: "A new stream is pending, not active. It cannot be withdrawn from until timelockSeconds elapse. This is the window a guardian is watching for.",
    tone: "warn" as const,
  },
  {
    n: "03",
    title: "Guardian freezes the vault",
    body: "A second, independent key calls freeze. Streams stop activating, no new streams can be created, and unallocated funds cannot be moved out. The guardian cannot redirect funds to itself either.",
    tone: "danger" as const,
  },
  {
    n: "04",
    title: "Nothing left to steal",
    body: "Recipients can still withdraw what already vested — that money was always theirs. Everything else stays in the vault. The attacker's ceiling was the caps, not the balance.",
    tone: "success" as const,
  },
];

const TONES = {
  accent: "text-accent border-accent/45 bg-accent/10",
  warn: "text-warn border-warn/40 bg-warn/10",
  danger: "text-danger border-danger/45 bg-danger/10",
  success: "text-success border-success/40 bg-success/10",
} as const;

export function BlastRadius() {
  return (
    <Section id="containment" className="border-b border-border py-20">
      <SectionHeading
        eyebrow="Blast radius"
        title="What a compromised authority key can do — and what it cannot"
        description="The point of a firewall is not to prevent the breach. It is to bound the damage to something you can survive. Here is the exact sequence Bulkhead enforces."
      />

      <ol className="mt-12 grid gap-4 lg:grid-cols-4">
        {STEPS.map((step, index) => (
          <li key={step.n} className="relative">
            <div className="card flex h-full flex-col p-5">
              <span
                className={
                  "num inline-flex h-8 w-8 items-center justify-center rounded-[9px] border text-[13px] font-semibold " +
                  TONES[step.tone]
                }
              >
                {step.n}
              </span>
              <h3 className="mt-4 text-[15px] font-semibold tracking-[-0.01em] text-text">
                {step.title}
              </h3>
              <p className="mt-2.5 text-[13px] leading-relaxed text-muted">{step.body}</p>
            </div>
            {index < STEPS.length - 1 ? (
              <span
                aria-hidden
                className="absolute -right-2.5 top-1/2 hidden h-px w-5 -translate-y-1/2 bg-border-strong lg:block"
              />
            ) : null}
          </li>
        ))}
      </ol>

      <div className="mt-8 rounded-[var(--radius-card)] border border-border bg-surface/60 px-5 py-4">
        <p className="text-[13px] leading-relaxed text-muted">
          <span className="font-semibold text-text">Worst case, stated plainly:</span> an attacker
          holding the authority key can open streams up to the caps you configured, to recipients you
          allow-listed, and only after the timelock. If the guardian is watching, the amount that
          actually leaves is zero.
        </p>
      </div>
    </Section>
  );
}
