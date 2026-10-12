import Link from "next/link";
import { MarketingShell, Section } from "@/components/MarketingShell";
import { Hero } from "@/components/landing/Hero";
import { Problem } from "@/components/landing/Problem";
import { BlastRadius } from "@/components/landing/BlastRadius";
import { Features } from "@/components/landing/Features";
import { SolanaSection } from "@/components/landing/SolanaSection";
import { Integrations } from "@/components/landing/Integrations";
import { Roadmap } from "@/components/landing/Roadmap";
import { Faq } from "@/components/landing/Faq";
import { buttonClasses } from "@/components/ui/Button";

export default function LandingPage() {
  return (
    <MarketingShell>
      <Hero />
      <Problem />
      <BlastRadius />
      <Features />
      <SolanaSection />
      <Integrations />
      <Roadmap />
      <Faq />

      <Section className="py-20">
        <div className="card relative overflow-hidden px-6 py-12 text-center sm:px-12">
          <div className="grid-backdrop pointer-events-none absolute inset-0 opacity-60" aria-hidden />
          <div className="relative mx-auto max-w-2xl">
            <h2 className="text-balance text-[26px] font-semibold tracking-[-0.02em] text-text sm:text-[32px]">
              Bound the damage before you need to
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-muted">
              Create a vault, set the caps, and put a guardian key on it. The dashboard runs against a
              deterministic mock, so you can walk the whole flow with no wallet and no RPC.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/app" className={buttonClasses("primary", "lg")}>
                Launch app
              </Link>
              <Link href="/docs" className={buttonClasses("outline", "lg")}>
                Read the docs
              </Link>
            </div>
          </div>
        </div>
      </Section>
    </MarketingShell>
  );
}
