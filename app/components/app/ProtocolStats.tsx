import { Address } from "@/components/ui/Address";
import { StatCell, StatStrip } from "@/components/ui/Stat";
import { Badge } from "@/components/ui/Badge";
import type { ProtocolView } from "@/lib/bulkhead";

export function ProtocolStats({ protocol, vaultCount }: { protocol: ProtocolView; vaultCount: number }) {
  return (
    <StatStrip>
      <StatCell label="Vaults" value={<span className="num">{vaultCount}</span>} hint="on this cluster" />
      <StatCell
        label="Protocol fee"
        value={<span className="num">{(protocol.feeBps / 100).toFixed(2)}%</span>}
        hint="assessed once, at stream creation"
      />
      <StatCell
        label="Fee treasury"
        value={<Address value={protocol.feeTreasury} />}
        hint="configured in the program"
      />
      <StatCell
        label="Program admin"
        value={<Address value={protocol.admin} />}
        hint={
          protocol.paused ? (
            <Badge tone="danger">Program paused</Badge>
          ) : (
            "no upgrade authority over user funds"
          )
        }
      />
    </StatStrip>
  );
}
