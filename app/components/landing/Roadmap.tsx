import { Section, SectionHeading } from "@/components/MarketingShell";

type Status = "shipped" | "active" | "planned";

const TONE: Record<Status, { label: string; className: string }> = {
  shipped: { label: "Shipped", className: "border-success/40 bg-success/10 text-success" },
  active: { label: "In progress", className: "border-accent/45 bg-accent/10 text-accent" },
  planned: { label: "Planned", className: "border-border bg-surface-2 text-muted" },
};

const PHASES = [
  {
    window: "Q4 2026",
    title: "Devnet protocol and dashboard",
    status: "shipped" as Status,
    items: [
      "Program-owned vaults for SPL and Token-2022 mints",
      "Linear streams with cliffs, cancel and close",
      "Policy engine: caps, allow-list, timelock, epoch window",
      "Guardian freeze and authority wind-down",
    ],
  },
  {
    window: "Q1 2027",
    title: "Hardening and integrations",
    status: "active" as Status,
    items: [
      "Squads v4 authority configuration presets",
      "Full Token-2022 transfer-fee test matrix",
      "Independent audit and published invariant report",
      "Stream transfer with policy re-check",
    ],
  },
  {
    window: "Q2 2027",
    title: "Mainnet and tooling",
    status: "planned" as Status,
    items: [
      "Mainnet-beta deployment with staged caps",
      "TypeScript SDK and a CLI for scripted payroll",
      "Pause-and-migrate flow between vault versions",
    ],
  },
  {
    window: "Later 2027",
    title: "Programmable treasury",
    status: "planned" as Status,
    items: [
      "Per-stream metadata (role, team, cost centre) as accounts",
      "Optional policy plug-ins executed as CPI before activation",
      "Reporting export for accounting systems",
    ],
  },
];

export function Roadmap() {
  return (
    <Section id="roadmap" className="border-b border-border py-20">
      <SectionHeading
        eyebrow="Roadmap"
        title="What exists, what is next, and what is not promised"
        description="We ship in the order that reduces the most treasury risk first. Dates are intent, not commitments."
      />

      <ol className="mt-12 grid gap-4 lg:grid-cols-4">
        {PHASES.map((phase) => {
          const tone = TONE[phase.status];
          return (
            <li key={phase.title} className="card flex h-full flex-col p-5">
              <div className="flex items-center justify-between gap-3">
                <span className="num text-[12px] text-faint">{phase.window}</span>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] ${tone.className}`}
                >
                  {tone.label}
                </span>
              </div>
              <h3 className="mt-3 text-[15px] font-semibold tracking-[-0.01em] text-text">
                {phase.title}
              </h3>
              <ul className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
                {phase.items.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-[13px] leading-snug text-muted">
                    <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-faint" aria-hidden />
                    {item}
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
