import { formatDuration } from "./format";

export type MintPreset = {
  address: string;
  symbol: string;
  decimals: number;
};

/**
 * Mints the demo offers out of the box. The real app would fetch decimals via
 * `getMint`; here they are pinned so amount parsing is exact with no RPC.
 */
export const MINT_PRESETS: MintPreset[] = [
  {
    address: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
    symbol: "USDC",
    decimals: 6,
  },
  {
    address: "So11111111111111111111111111111111111111112",
    symbol: "wSOL",
    decimals: 9,
  },
  {
    address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    symbol: "USDC",
    decimals: 6,
  },
];

const BY_ADDRESS = new Map(MINT_PRESETS.map((preset) => [preset.address, preset]));

export function decimalsForMint(mint: string): number {
  return BY_ADDRESS.get(mint)?.decimals ?? 6;
}

export function symbolForMint(mint: string): string | undefined {
  return BY_ADDRESS.get(mint)?.symbol;
}

/** Best-effort base58 check so obviously-wrong addresses are caught client-side. */
export function isLikelyBase58Address(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value.trim());
}

/** describe a duration in seconds for form hints, e.g. "1d 4h (100800s)". */
export function describeDuration(seconds: bigint): string {
  if (seconds <= 0n) return "not set";
  return `${formatDuration(seconds)} (${seconds.toString()}s)`;
}
