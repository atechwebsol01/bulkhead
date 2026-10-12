import { describe, expect, it } from "vitest";
import {
  formatAmount,
  formatBps,
  formatDuration,
  formatPercent,
  formatTimestamp,
  parseAmount,
  ratio,
  shortenAddress,
} from "../format";

describe("formatAmount", () => {
  it("formats base units with the right decimals", () => {
    expect(formatAmount(1_500_000n, 6)).toBe("1.5");
    expect(formatAmount(1_000_000n, 6)).toBe("1");
  });

  it("groups thousands and trims trailing zeros", () => {
    expect(formatAmount(1_234_567_000_000n, 6)).toBe("1,234,567");
    expect(formatAmount(1_234_500_000n, 6)).toBe("1,234.5");
  });

  it("truncates toward zero rather than rounding up", () => {
    // 0.9999999 USDC with 6dp -> must not show 1
    expect(formatAmount(999_999n, 6)).toBe("0.999999");
  });

  it("honours maxFractionDigits", () => {
    expect(formatAmount(1_234_567n, 6, { maxFractionDigits: 2 })).toBe("1.23");
  });

  it("handles zero and negatives", () => {
    expect(formatAmount(0n, 9)).toBe("0");
    expect(formatAmount(-2_500_000n, 6)).toBe("-2.5");
  });

  it("appends a symbol when asked", () => {
    expect(formatAmount(2_000_000n, 6, { symbol: "USDC" })).toBe("2 USDC");
  });

  it("handles 9-decimal SOL amounts", () => {
    expect(formatAmount(1_000_000_000n, 9)).toBe("1");
    expect(formatAmount(1_500_000_000n, 9)).toBe("1.5");
  });

  it("rejects nonsense decimals", () => {
    expect(() => formatAmount(1n, -1)).toThrow(RangeError);
    expect(() => formatAmount(1n, 40)).toThrow(RangeError);
  });
});

describe("parseAmount", () => {
  it("round-trips common inputs", () => {
    expect(parseAmount("1.5", 6)).toBe(1_500_000n);
    expect(parseAmount("1", 9)).toBe(1_000_000_000n);
    expect(parseAmount("0.000001", 6)).toBe(1n);
  });

  it("truncates excess precision and rejects junk", () => {
    expect(parseAmount("1.1234567", 6)).toBe(1_123_456n);
    expect(parseAmount("abc", 6)).toBeNull();
    expect(parseAmount("", 6)).toBeNull();
    expect(parseAmount(".", 6)).toBeNull();
  });
});

describe("formatDuration", () => {
  it("renders at most two units", () => {
    expect(formatDuration(30)).toBe("30s");
    expect(formatDuration(90)).toBe("1m 30s");
    expect(formatDuration(3_600)).toBe("1h");
    expect(formatDuration(100_800n)).toBe("1d 4h");
    expect(formatDuration(90_000)).toBe("1d 1h");
  });

  it("renders zero and negatives as 0s", () => {
    expect(formatDuration(0)).toBe("0s");
    expect(formatDuration(-5)).toBe("0s");
    expect(formatDuration(0n)).toBe("0s");
  });
});

describe("formatTimestamp", () => {
  it("renders a stable UTC timestamp", () => {
    expect(formatTimestamp(0n)).toBe("—");
    expect(formatTimestamp(1_700_000_000n)).toBe("2023-11-14 22:13 UTC");
  });
});

describe("shortenAddress", () => {
  it("truncates long addresses and leaves short ones alone", () => {
    expect(shortenAddress("9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin")).toBe("9xQe…VFin");
    expect(shortenAddress("abc")).toBe("abc");
    expect(shortenAddress("123456789", 2)).toBe("12…89");
  });
});

describe("ratio / percent helpers", () => {
  it("computes a clamped bigint ratio", () => {
    expect(ratio(50n, 100n)).toBe(0.5);
    expect(ratio(0n, 100n)).toBe(0);
    expect(ratio(1n, 0n)).toBe(0);
    expect(ratio(200n, 100n)).toBe(1);
  });

  it("formats percentages and basis points", () => {
    expect(formatPercent(0.4237)).toBe("42.4%");
    expect(formatPercent(-1)).toBe("0.0%");
    expect(formatBps(25)).toBe("0.25%");
    expect(formatBps(100)).toBe("1%");
  });
});
