import { Section, SectionHeading } from "@/components/MarketingShell";

const CASES = [
  {
    tag: "Today",
    title: "A single hot key",
    body: "One keypair signs payroll. It lives on a laptop or a CI runner. The day it leaks, the entire treasury is one transaction away, and every recurring payout stops the moment you rotate it.",
    points: [
      "Full drain in a single signature",
      "No rate limit, no recipient allow-list",
      "Rotation breaks every scheduled payment",
    ],
    tone: "danger" as const,
  },
  {
    tag: "Also today",
    title: "A multisig",
    body: "Threshold signatures remove the single point of failure for custody, but they are a poor fit for continuous payments. Every contributor payout becomes an approval ceremony, and there is no policy layer at all.",
    points: [
      "Coordination cost per payout",
      "Grows into a proposal backlog",
      "Approvals are all-or-nothing",
    ],
    tone: "warn" as const,
  },
];

export function Problem() {
  return (
    <Section id="problem" className="border-b border-border py-20">
      <SectionHeading
        eyebrow="The problem"
        title="Treasury custody and spending authority are the same key today"
        description="Bulkhead separates them. Custody stays with a vault the program owns; spending authority is a separate key that can only move funds inside the bounds a policy sets in advance. Comprising the spending key is no longer the same as losing the treasury."
      />

      <div className="mt-12 grid gap-5 md:grid-cols-2">
        {CASES.map((item) => (
          <article key={item.title} className="card flex flex-col p-6">
            <div className="flex items-center gap-3">
              <span
                className={
                  "inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] font-medium uppercase tracking-[0.08em] " +
                  (item.tone === "danger"
                    ? "border-danger/45 bg-danger/10 text-danger"
                    : "border-warn/40 bg-warn/10 text-warn")
                }
              >
                {item.tag}
              </span>
              <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-text">{item.title}</h3>
            </div>
            <p className="mt-4 text-[14px] leading-relaxed text-muted">{item.body}</p>
            <ul className="mt-5 flex flex-col gap-2 border-t border-border pt-5">
              {item.points.map((point) => (
                <li key={point} className="flex items-start gap-2.5 text-[13px] text-muted">
                  <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-faint" aria-hidden />
                  {point}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </Section>
  );
}
