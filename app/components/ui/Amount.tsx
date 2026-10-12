import { formatAmount } from "@/lib/format";
import { cn } from "./cn";

/**
 * One place where token amounts are rendered. Always mono, always tabular,
 * always truncated toward zero.
 */
export function Amount({
  value,
  decimals,
  symbol,
  unit = false,
  maxFractionDigits,
  className,
}: {
  value: bigint;
  decimals: number;
  symbol?: string;
  /** Render the symbol in a dimmer weight (default true). */
  unit?: boolean;
  maxFractionDigits?: number;
  className?: string;
}) {
  const formatted = formatAmount(value, decimals, { maxFractionDigits });
  return (
    <span className={cn("num inline-flex items-baseline gap-1", className)}>
      <span>{formatted}</span>
      {symbol ? (
        <span className={cn("text-[0.82em]", unit ? "text-muted" : "text-text")}>{symbol}</span>
      ) : null}
    </span>
  );
}
