import { Section, SectionHeading } from "@/components/MarketingShell";
import { Stat } from "@/components/ui/Stat";

const REASONS = [
  {
    value: "200ms",
    label: "slot time",
    body: "Solana's slot time stepped from 400ms to 250ms and then to 200ms in October 2026. Cheap, fast finality is what makes per-second settlement practical rather than a novelty.",
  },
  {
    value: "<$0.001",
    label: "per transfer",
    body: "A contributor claiming daily costs a fraction of a cent. Vaults can afford to let recipients withdraw whenever they like instead of waiting for a payout run.",
  },
  {
    value: "1s",
    label: "settlement resolution",
    body: "Vesting is defined in whole seconds. The program floors every computation, so the recipient is never shown a number they cannot actually withdraw.",
  },
];

const NOTES = [
  {
    title: "Accounts are just PDAs",
    body: "A vault, its token account, its policy and each stream are program-derived accounts. State is inspectable by anyone and needs no indexer to be correct.",
  },
  {
    title: "No off-chain signer",
    body: "Streams activate and vest without a cron job or a server signing transactions on your behalf. If Bulkhead's infrastructure disappears, your vault keeps working.",
  },
  {
    title: "Composes with what you have",
    body: "The vault authority can be a Squads v4 multisig, so custody stays behind your existing threshold while Bulkhead supplies the continuous-payment layer and the spend caps.",
  },
];

export function SolanaSection() {
  return (
    <Section id="solana" className="border-b border-border py-20">
      <div className="grid gap-12 lg:grid-cols-[0.9fr_1.1fr]">
        <SectionHeading
          eyebrow="Built for Solana"
          title="Streaming only makes sense on a chain cheap enough to stream on"
          description="Bulkhead is Solana-native by design. The economics of per-second settlement, and the account model that makes a program-owned vault trustworthy, both depend on the base layer."
        />

        <div className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-3">
            {REASONS.map((reason) => (
              <div key={reason.label} className="card p-5">
                <Stat label={reason.label} value={reason.value} />
                <p className="mt-3 text-[12.5px] leading-relaxed text-muted">{reason.body}</p>
              </div>
            ))}
          </div>

          <div className="card divide-y divide-border">
            {NOTES.map((note) => (
              <div key={note.title} className="px-5 py-4">
                <h3 className="text-[13px] font-semibold text-text">{note.title}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-muted">{note.body}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Section>
  );
}
