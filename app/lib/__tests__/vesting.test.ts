import { describe, expect, it } from "vitest";
import { computeVested, type VestingStream } from "../bulkhead";

/**
 * `computeVested` mirrors the on-chain math: linear, integer floor division, no
 * floating point. These cases pin the boundaries that matter in production.
 */

function stream(partial: Partial<VestingStream> = {}): VestingStream {
  return {
    totalAmount: 1_000n,
    startTs: 0n,
    cliffTs: 0n,
    endTs: 100n,
    cancelled: false,
    ...partial,
  };
}

describe("computeVested", () => {
  it("returns 0 before the start when there is no cliff", () => {
    expect(computeVested(stream({ startTs: 50n, cliffTs: 50n }), 10n)).toBe(0n);
  });

  it("returns 0 one second before the cliff", () => {
    const s = stream({ startTs: 1_000n, cliffTs: 2_000n, endTs: 3_000n });
    expect(computeVested(s, 1_999n)).toBe(0n);
  });

  it("vends the linear amount exactly at the cliff boundary", () => {
    const s = stream({ startTs: 1_000n, cliffTs: 2_000n, endTs: 3_000n });
    // 1000 * (2000 - 1000) / (3000 - 1000) = 500
    expect(computeVested(s, 2_000n)).toBe(500n);
  });

  it("vends 50% exactly at the midpoint", () => {
    expect(computeVested(stream(), 50n)).toBe(500n);
  });

  it("vends the full amount exactly at the end", () => {
    expect(computeVested(stream(), 100n)).toBe(1_000n);
  });

  it("stays at the full amount after the end", () => {
    expect(computeVested(stream(), 10_000n)).toBe(1_000n);
  });

  it("floors the linear interpolation instead of rounding up", () => {
    const s = stream({ totalAmount: 1_000n, startTs: 0n, cliffTs: 0n, endTs: 3n });
    expect(computeVested(s, 1n)).toBe(333n);
    expect(computeVested(s, 2n)).toBe(666n);
  });

  it("freezes accrual at cancelledAt when queried after cancellation", () => {
    const s = stream({ cancelled: true, cancelledAt: 40n });
    expect(computeVested(s, 80n)).toBe(400n);
    expect(computeVested(s, 40n)).toBe(400n);
  });

  it("still accrues normally before cancelledAt", () => {
    const s = stream({ cancelled: true, cancelledAt: 40n });
    expect(computeVested(s, 20n)).toBe(200n);
  });

  it("caps at total when cancellation lands after the schedule ends", () => {
    const s = stream({ cancelled: true, cancelledAt: 200n });
    expect(computeVested(s, 250n)).toBe(1_000n);
  });

  it("treats a zero-duration schedule as fully vested at start", () => {
    const s = stream({ startTs: 1_000n, cliffTs: 1_000n, endTs: 1_000n });
    expect(computeVested(s, 1_000n)).toBe(1_000n);
    expect(computeVested(s, 5_000n)).toBe(1_000n);
    expect(computeVested(s, 500n)).toBe(0n);
  });

  it("vests in full for an inverted schedule once now passes endTs", () => {
    // `math.rs::vested_amount` checks `now >= end_ts` *before* the duration
    // guard, so this returns the full amount. An earlier revision of this file
    // tested the degenerate case first and returned 0 here, disagreeing with the
    // chain about an impossible stream.
    const s = stream({ startTs: 1_000n, cliffTs: 0n, endTs: 500n });
    expect(computeVested(s, 600n)).toBe(1_000n);
    expect(computeVested(s, 5_000n)).toBe(1_000n);
  });

  it("fails closed for an inverted schedule queried before endTs", () => {
    // The one place this helper deliberately differs from the chain: on chain
    // this is `Err(InvalidSchedule)`. Failing closed means 0, never the total.
    const s = stream({ startTs: 1_000n, cliffTs: 0n, endTs: 500n });
    expect(computeVested(s, 100n)).toBe(0n);
    expect(computeVested(s, 499n)).toBe(0n);
  });

  it("returns 0 for a zero-amount stream", () => {
    expect(computeVested(stream({ totalAmount: 0n }), 50n)).toBe(0n);
  });

  it("never loses precision on large u64-sized amounts", () => {
    const total = 2n ** 60n; // ~1.15e18
    const s = stream({ totalAmount: total, startTs: 0n, cliffTs: 0n, endTs: 1_000n });
    expect(computeVested(s, 500n)).toBe(total / 2n);
    expect(computeVested(s, 999n)).toBe((total * 999n) / 1_000n);
  });

  it("ignores cancelledAt for a stream that is not cancelled", () => {
    const s = stream({ cancelled: false, cancelledAt: 40n });
    expect(computeVested(s, 80n)).toBe(800n);
  });
});
