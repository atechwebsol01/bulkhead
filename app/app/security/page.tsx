import type { Metadata } from "next";
import Link from "next/link";
import { MarketingShell, Section, SectionHeading } from "@/components/MarketingShell";
import { Badge } from "@/components/ui/Badge";
import { Notice } from "@/components/ui/Feedback";
import { buttonClasses } from "@/components/ui/Button";

export const metadata: Metadata = {
  title: "Security",
  description:
    "Bulkhead security posture: threat model, on-chain invariants, what a compromised authority key can and cannot do, and the vulnerability disclosure policy.",
};

const CAN = [
  "Open new streams that satisfy policy — inside the per-stream cap, the per-epoch cap, the total commitment ceiling and the recipient allow-list.",
  "Rotate the guardian and edit the policy for streams created in the future.",
  "Pause new streams (wind-down) and cancel any stream that was created as cancellable.",
  "Withdraw unallocated funds — but never funds already committed to a live stream.",
];

const CANNOT = [
  "Activate a stream before its timelock has elapsed.",
  "Exceed the caps that were configured before the key was compromised.",
  "Withdraw a recipient's vested balance, or claw back anything already streamed.",
  "Sign as the guardian, and therefore cannot lift its own freeze.",
  "Upgrade the program or move tokens out of the vault account without a stream.",
];

const INVARIANTS = [
  {
    id: "inv-balance",
    title: "Vault solvency",
    body: "available + outstanding + totalStreamed is never greater than the vault token account balance for the whole lifetime of the vault. Deposits increase it, withdrawals and stream creation move value between the buckets, and nothing else changes it.",
  },
  {
    id: "inv-vesting",
    title: "Vesting monotonicity",
    body: "For any stream, vested(t + 1) >= vested(t) for all t before the end, and a recipient's withdrawable amount equals vested minus withdrawn. Cancellation freezes vested at the cancellation timestamp and never reduces it.",
  },
  {
    id: "inv-caps",
    title: "Cap enforcement",
    body: "No instruction can create a stream that would push a vault above its per-stream cap, per-epoch cap or total commitment cap. These are checked against committed state at execution time, not against a client-provided estimate.",
  },
  {
    id: "inv-timelock",
    title: "Timelock integrity",
    body: "A stream created under a non-zero timelock cannot be activated, withdrawn from or transferred before executableAt. The clock is read from the cluster clock sysvar and cannot be supplied by the caller.",
  },
  {
    id: "inv-guardian",
    title: "Guardian confinement",
    body: "The guardian account has exactly two effects in the program: set frozen and clear frozen. No instruction reachable by the guardian moves tokens, changes a recipient, or edits policy.",
  },
  {
    id: "inv-recipient",
    title: "Recipient exit",
    body: "Freezing, pausing or upgrading cannot block a recipient from withdrawing a balance that has already vested. This is the property that makes the freeze credible.",
  },
];

export default function SecurityPage() {
  return (
    <MarketingShell>
      <Section className="border-b border-border py-16">
        <SectionHeading
          eyebrow="Security"
          title="What this system assumes, and what it refuses to trust"
          description="Bulkhead is small on purpose. This page states the threat model, the invariants the program holds, and the blast radius of a stolen key. If any of it reads as hand-waving, treat that as a bug."
        />
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Badge tone="warn" dot>
            Unaudited
          </Badge>
          <Badge tone="neutral">Devnet only</Badge>
          <span className="text-[13px] text-muted">
            Status published with this build. Update it when the audit lands.
          </span>
        </div>
      </Section>

      <Section id="threat-model" className="scroll-mt-20 border-b border-border py-16">
        <SectionHeading
          eyebrow="Threat model"
          title="Adversaries we design against"
          description="The primary threat is a stolen spending key. Secondary threats are a malicious recipient, a clumsy authority, and a build pipeline that has drifted from the audited commit."
        />

        <div className="mt-10 grid gap-4 md:grid-cols-2">
          <div className="card p-6">
            <h3 className="text-[15px] font-semibold text-text">In scope</h3>
            <ul className="mt-4 flex flex-col gap-3">
              {[
                "A leaked or phished authority keypair, used by a remote attacker.",
                "A compromised contributor who redirects their own stream.",
                "A guardian key that is itself lost or stolen.",
                "A CPI caller passing stale or attacker-chosen accounts to the program.",
                "A client computing a wrong claimable number — the chain must be the authority, not the UI.",
              ].map((item) => (
                <li key={item} className="flex gap-2.5 text-[13px] leading-relaxed text-muted">
                  <span className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-faint" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="card p-6">
            <h3 className="text-[15px] font-semibold text-text">Out of scope</h3>
            <ul className="mt-4 flex flex-col gap-3">
              {[
                "Loss of the guardian key and the authority key at the same time by the same actor.",
                "A malicious Squads multisig controlling the vault authority — that is your custody layer.",
                "An attacker who controls the cluster clock or the Solana runtime itself.",
                "Token-2022 transfer hooks authored by a third party doing arbitrary work on transfer.",
                "Front-end supply-chain attacks; build the dashboard from a signed commit.",
              ].map((item) => (
                <li key={item} className="flex gap-2.5 text-[13px] leading-relaxed text-muted">
                  <span className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-faint" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      <Section className="border-b border-border py-16">
        <SectionHeading
          eyebrow="Blast radius"
          title="With the authority key, an attacker can —"
        />
        <div className="mt-10 grid gap-4 md:grid-cols-2">
          <div className="card border-danger/40 p-6">
            <h3 className="text-[15px] font-semibold text-danger">Can</h3>
            <ul className="mt-4 flex flex-col gap-3">
              {CAN.map((item) => (
                <li key={item} className="flex gap-2.5 text-[13px] leading-relaxed text-muted">
                  <span className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-danger/70" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <div className="card border-success/40 p-6">
            <h3 className="text-[15px] font-semibold text-success">Cannot</h3>
            <ul className="mt-4 flex flex-col gap-3">
              {CANNOT.map((item) => (
                <li key={item} className="flex gap-2.5 text-[13px] leading-relaxed text-muted">
                  <span className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-success/70" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <Notice tone="warn" title="What this depends on" className="mt-6">
          The containment story only holds if the timelock is long enough for a human to notice a
          pending stream, and if the guardian key is held by someone who is not the authority holder.
          A 60-second timelock and a guardian that is a second key on the same laptop is theatre.
        </Notice>
      </Section>

      <Section id="invariants" className="scroll-mt-20 border-b border-border py-16">
        <SectionHeading
          eyebrow="Invariants"
          title="Properties the program must not break"
          description="Each of these is intended to be asserted in the test suite. A change that violates one is a security regression, not a refactor."
        />
        <ol className="mt-10 grid gap-4 md:grid-cols-2">
          {INVARIANTS.map((invariant, index) => (
            <li key={invariant.id} id={invariant.id} className="card scroll-mt-24 p-5">
              <div className="flex items-center gap-3">
                <span className="num text-[12px] text-faint">{String(index + 1).padStart(2, "0")}</span>
                <h3 className="text-[14px] font-semibold text-text">{invariant.title}</h3>
              </div>
              <p className="mt-2.5 text-[13px] leading-relaxed text-muted">{invariant.body}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section id="disclosure" className="scroll-mt-20 border-b border-border py-16">
        <div className="grid gap-10 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <SectionHeading
              eyebrow="Disclosure"
              title="Reporting a vulnerability"
              description="We would rather hear about a bug from you than from an incident. There is no bug bounty programme yet; there is a commitment to respond."
            />
            <ol className="mt-8 flex flex-col gap-4">
              {[
                "Email the address below with a description, the affected instruction or account, and a reproduction against devnet or a local validator.",
                "We acknowledge within 72 hours and give an initial severity assessment within five working days.",
                "We agree a disclosure date with you. Default is 90 days from acknowledgement, or sooner if a fix ships first.",
                "If the issue is live, we may pause the program on devnet while a fix is prepared. Mainnet deploys are staged behind caps for exactly this reason.",
              ].map((step, index) => (
                <li key={step} className="flex gap-4">
                  <span className="num mt-[2px] shrink-0 text-[12px] text-faint">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="text-[13px] leading-relaxed text-muted">{step}</span>
                </li>
              ))}
            </ol>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/docs" className={buttonClasses("outline", "md")}>
                Read the protocol docs
              </Link>
              <Link href="/#containment" className={buttonClasses("secondary", "md")}>
                How containment works
              </Link>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="border-b border-border px-5 py-4">
              <h3 className="text-[13px] font-semibold text-text">security.txt</h3>
              <p className="mt-1 text-[12px] text-muted">
                Machine-readable, in the spirit of RFC 9116.
              </p>
            </div>
            <pre className="overflow-x-auto px-5 py-4">
              <code className="num text-[12px] leading-relaxed text-muted">{`Contact: security@bulkhead.example
Expires: 2027-10-12T00:00:00.000Z
Preferred-Languages: en
Canonical: https://bulkhead.example/.well-known/security.txt
Policy: https://bulkhead.example/security#disclosure
Encryption: https://bulkhead.example/pgp.txt
Acknowledgments: https://bulkhead.example/security#credits`}</code>
            </pre>
            <div className="border-t border-border px-5 py-4 text-[12px] leading-relaxed text-faint">
              Replace the placeholder domains with the real ones before this is published. The
              canonical file should be served from <span className="num">/.well-known/security.txt</span>.
            </div>
          </div>
        </div>
      </Section>
    </MarketingShell>
  );
}
