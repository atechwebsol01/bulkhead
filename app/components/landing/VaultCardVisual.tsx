import { Address } from "@/components/ui/Address";
import { Badge } from "@/components/ui/Badge";
import { ratio } from "@/lib/format";

const AVAILABLE = 340_112.42;
const COMMITTED = 120_000;

const STREAMS = [
  { name: "A. Doherty", amount: "96,000.00", pct: 0.25, state: "active" as const },
  { name: "B. Nguyen", amount: "48,000.00", pct: 0.03, state: "active" as const },
  { name: "C. Ortez", amount: "12,000.00", pct: 1, state: "completed" as const },
  { name: "D. Haddad", amount: "30,000.00", pct: 0, state: "pending" as const },
];

function Bar({ value }: { value: number }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
      <div
        className="h-full rounded-full bg-accent"
        style={{ width: `${Math.round(ratio(BigInt(Math.round(value * 1000)), 1000n) * 100)}%` }}
      />
    </div>
  );
}

export function VaultCardVisual() {
  return (
    <div className="card relative overflow-hidden p-1.5 shadow-[var(--shadow-pop)]">
      <div className="rounded-[11px] border border-border bg-surface-2/60">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-accent/15 text-[11px] font-semibold text-accent">
              A
            </span>
            <div>
              <p className="text-[13px] font-semibold text-text">Core team payroll</p>
              <Address value="Vau1tPayro11Usdc7Qm2XwR8cJ4nH9pL3sD7vZ" full />
            </div>
          </div>
          <Badge tone="success" dot>
            Live
          </Badge>
        </div>

        <div className="grid grid-cols-3 gap-px bg-border">
          {[
            { label: "Available", value: AVAILABLE.toLocaleString("en-US", { minimumFractionDigits: 2 }) },
            { label: "Committed", value: COMMITTED.toLocaleString("en-US", { minimumFractionDigits: 2 }) },
            { label: "Streams", value: "5" },
          ].map((cell) => (
            <div key={cell.label} className="bg-surface px-4 py-3.5">
              <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">
                {cell.label}
              </p>
              <p className="num mt-1 text-[16px] font-semibold text-text">{cell.value}</p>
              <p className="text-[11px] text-faint">USDC</p>
            </div>
          ))}
        </div>

        <div className="divide-y divide-border">
          {STREAMS.map((stream) => (
            <div key={stream.name} className="px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13px] text-text">{stream.name}</span>
                <span className="flex items-center gap-2">
                  <span className="num text-[12px] text-muted">{stream.amount}</span>
                  <span
                    className={
                      "num text-[11px] " +
                      (stream.state === "completed"
                        ? "text-success"
                        : stream.state === "pending"
                          ? "text-warn"
                          : "text-faint")
                    }
                  >
                    {Math.round(stream.pct * 100)}%
                  </span>
                </span>
              </div>
              <div className="mt-2">
                <Bar value={stream.pct} />
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border bg-surface px-4 py-3">
          <span className="text-[11px] text-faint">
            Spend this epoch <span className="num text-muted">18,000 / 120,000</span>
          </span>
          <span className="text-[11px] text-faint">
            Timelock <span className="num text-muted">24h</span>
          </span>
        </div>
      </div>

      <p className="px-3 py-3 text-[11px] leading-relaxed text-faint">
        Illustrative vault. Connect the app to a cluster to read real accounts.
      </p>
    </div>
  );
}
