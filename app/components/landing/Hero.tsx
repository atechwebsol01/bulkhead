import Link from "next/link";
import { buttonClasses } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { VaultCardVisual } from "./VaultCardVisual";

const FACTS = [
  { value: "200ms", label: "slot time, Oct 2026" },
  { value: "<$0.001", label: "typical transfer fee" },
  { value: "1s", label: "stream settlement granularity" },
];

export function Hero() {
  return (
    <section className="relative overflow-hidden border-b border-border">
      <div className="grid-backdrop pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative mx-auto grid max-w-6xl gap-12 px-5 pb-16 pt-16 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:pb-24 lg:pt-24">
        <div>
          <Badge tone="accent" dot>
            Solana · non-custodial
          </Badge>

          <h1 className="mt-5 text-balance text-[34px] font-semibold leading-[1.08] tracking-[-0.03em] text-text sm:text-[46px]">
            Pay contributors per second.
            <br />
            Lose a key, not the treasury.
          </h1>

          <p className="mt-6 max-w-xl text-[16px] leading-relaxed text-muted">
            Bulkhead keeps your SPL tokens in a program-owned vault and streams them to contributors
            on a linear schedule. A policy engine caps every stream, every epoch and every recipient.
            If the spending key is compromised, a guardian freezes the vault inside a timelock window
            and the attacker gets nothing that has not already vested.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/app" className={buttonClasses("primary", "lg")}>
              Launch app
            </Link>
            <Link href="/security" className={buttonClasses("outline", "lg")}>
              Read the threat model
            </Link>
          </div>

          <dl className="mt-12 grid max-w-lg grid-cols-3 gap-6 border-t border-border pt-6">
            {FACTS.map((fact) => (
              <div key={fact.label}>
                <dt className="sr-only">{fact.label}</dt>
                <dd>
                  <span className="num block text-[20px] font-semibold text-text">{fact.value}</span>
                  <span className="mt-1 block text-[12px] leading-snug text-faint">{fact.label}</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="lg:pl-6">
          <VaultCardVisual />
        </div>
      </div>
    </section>
  );
}
