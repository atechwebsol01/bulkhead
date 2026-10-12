/**
 * Pure formatting helpers. Everything here is deterministic and dependency-free
 * so it can run on the server, the client and inside vitest without a DOM.
 */

const GROUP_DIGITS = /\B(?=(\d{3})+(?!\d))/g;

/** Insert thousands separators into a plain integer string. */
function groupThousands(value: string): string {
  return value.replace(GROUP_DIGITS, ",");
}

/** Round-toward-zero integer division that works for negative bigints. */
function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  if (a % b !== 0n && a < 0n !== b < 0n) return q - 1n;
  return q;
}

export type AmountFormatOptions = {
  /** How many fractional digits to show at most. Defaults to min(decimals, 6). */
  maxFractionDigits?: number;
  /** Trim trailing zeros in the fraction (default true). */
  trim?: boolean;
  /** Append a ticker, e.g. "USDC". */
  symbol?: string;
};

/**
 * Format a base-unit bigint (e.g. lamports) as a human decimal string.
 * Truncates toward zero — never rounds up a balance the user cannot spend.
 */
export function formatAmount(
  value: bigint,
  decimals: number,
  options: AmountFormatOptions = {},
): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new RangeError(`decimals must be an integer in [0, 36], got ${decimals}`);
  }
  const { maxFractionDigits = Math.min(decimals, 6), trim = true, symbol } = options;
  if (maxFractionDigits < 0) throw new RangeError("maxFractionDigits must be >= 0");

  const negative = value < 0n;
  const magnitude = negative ? -value : value;
  const base = 10n ** BigInt(decimals);

  const whole = magnitude / base;
  const remainder = magnitude % base;

  let fraction = remainder.toString().padStart(decimals, "0").slice(0, maxFractionDigits);
  if (trim) fraction = fraction.replace(/0+$/, "");

  const body = fraction.length > 0
    ? `${groupThousands(whole.toString())}.${fraction}`
    : groupThousands(whole.toString());

  const sign = negative && (whole !== 0n || fraction.length > 0) ? "-" : "";
  return symbol ? `${sign}${body} ${symbol}` : `${sign}${body}`;
}

/** Parse a human decimal string into base-unit bigint. Returns null when invalid. */
export function parseAmount(input: string, decimals: number): bigint | null {
  const trimmed = input.trim();
  if (trimmed === "" || !/^\d*\.?\d*$/.test(trimmed) || trimmed === ".") return null;
  const [whole = "", frac = ""] = trimmed.split(".");
  if (whole === "" && frac === "") return null;
  const padded = (frac + "0".repeat(decimals)).slice(0, decimals);
  try {
    return BigInt(`${whole || "0"}${padded}` || "0");
  } catch {
    return null;
  }
}

/** Alias for {@link parseAmount} — the UI reads better as "to base units". */
export const toBaseUnits = parseAmount;

/**
 * Compact duration rendering with at most two units: `1d 4h`, `2h 30m`, `30s`.
 * Zero renders as `0s`.
 */
export function formatDuration(seconds: bigint | number): string {
  const total = typeof seconds === "bigint" ? Number(seconds) : seconds;
  if (!Number.isFinite(total) || total <= 0) return "0s";

  const whole = Math.floor(total);
  const days = Math.floor(whole / 86_400);
  const hours = Math.floor((whole % 86_400) / 3_600);
  const minutes = Math.floor((whole % 3_600) / 60);
  const secs = whole % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (secs > 0) parts.push(`${secs}s`);

  if (parts.length === 0) return "0s";
  return parts.slice(0, 2).join(" ");
}

/** Render a Unix timestamp (seconds) as a stable UTC string. */
export function formatTimestamp(ts: bigint | number): string {
  const seconds = typeof ts === "bigint" ? Number(ts) : ts;
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const date = new Date(seconds * 1000);
  const pad = (n: number, width = 2) => n.toString().padStart(width, "0");
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`
  );
}

/** Shorten a base58 address to `9xQe…VFin`. */
export function shortenAddress(address: string, visible = 4): string {
  if (address.length <= visible * 2 + 1) return address;
  return `${address.slice(0, visible)}…${address.slice(-visible)}`;
}

/** Percentage with a fixed fraction, e.g. 0.4237 -> "42.4%". */
export function formatPercent(fraction: number, fractionDigits = 1): string {
  if (!Number.isFinite(fraction)) return "—";
  const clamped = Math.min(Math.max(fraction, 0), 1);
  return `${(clamped * 100).toFixed(fractionDigits)}%`;
}

/** Basis points -> "0.25%". */
export function formatBps(bps: number): string {
  return `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;
}

/**
 * Ratio of `part` to `total` as a number in [0, 1]. Bigint-safe.
 * Returns 0 when `total` is zero.
 */
export function ratio(part: bigint, total: bigint): number {
  if (total <= 0n) return 0;
  const negative = part < 0n;
  const magnitude = negative ? -part : part;
  const scaled = (magnitude * 1_000_000n) / total;
  const value = Number(scaled) / 1_000_000;
  return negative ? -value : Math.min(value, 1);
}

/** Normalize a bigint with `decimals` into a JS number (display only, lossy). */
export function toNumber(value: bigint, decimals: number): number {
  return Number(value) / 10 ** decimals;
}

export { floorDiv };
