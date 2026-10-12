import Link from "next/link";
import { Section, SectionHeading } from "@/components/MarketingShell";
import { Badge } from "@/components/ui/Badge";

const INTEGRATIONS = [
  {
    name: "Squads v4",
    status: "authority" as const,
    body: "Point a vault's authority at a Squads v4 multisig and custody stays behind your existing approval threshold. Proposals originate in Squads; Bulkhead enforces the spending policy that Squads cannot express.",
    links: [
      { href: "/docs#squads", label: "Wiring Squads as authority" },
      { href: "/security#invariants", label: "Invariants that still hold" },
    ],
  },
  {
    name: "Token-2022",
    status: "supported" as const,
    body: "Vaults accept classic SPL and Token-2022 mints. Transfer fees and transfer hooks are read from the post-transfer balance, so vault accounting stays exact and a fee never silently eats a contributor's stream.",
    links: [
      { href: "/docs#token-2022", label: "Token-2022 accounting" },
      { href: "/security#invariants", label: "Balance invariants" },
    ],
  },
  {
    name: "No oracle",
    status: "by design" as const,
    body: "Caps are denominated in the vault's own token. Bulkhead never reads a price feed, so there is no Pyth dependency to manipulate, no staleness edge case, and no third party that can change your spend limits.",
    links: [
      { href: "/docs#policy", label: "Policy units" },
      { href: "/security#threat-model", label: "Why no oracle" },
    ],
  },
];

export function Integrations() {
  return (
    <Section id="integrations" className="border-b border-border py-20">
      <SectionHeading
        eyebrow="Integrations"
        title="Fits the pieces you already run"
        description="Bulkhead is deliberately small. It does one thing the rest of the stack does not, and composes with the rest."
      />

      <div className="mt-12 grid gap-4 lg:grid-cols-3">
        {INTEGRATIONS.map((integration) => (
          <article key={integration.name} className="card flex flex-col p-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-text">
                {integration.name}
              </h3>
              <Badge tone="accent">{integration.status}</Badge>
            </div>
            <p className="mt-3 flex-1 text-[13px] leading-relaxed text-muted">{integration.body}</p>
            <div className="mt-5 flex flex-col gap-2 border-t border-border pt-4">
              {integration.links.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="text-[13px] font-medium text-accent transition-colors hover:text-accent-strong"
                >
                  {link.label} →
                </Link>
              ))}
            </div>
          </article>
        ))}
      </div>
    </Section>
  );
}
