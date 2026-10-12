/**
 * Vesting math. This is the single source of truth for "how much has this
 * stream earned so far" and mirrors the on-chain implementation: linear, integer
 * floor division, no floating point anywhere, and the same branch order as
 * `programs/bulkhead/src/math.rs::vested_amount`.
 *
 * Linear vesting between `startTs` and `endTs` with an optional `cliffTs`.
 * Nothing is claimable before the cliff; at/after the cliff the curve is linear
 * from `startTs` (so a stream 25% through its schedule that has just cleared its
 * cliff is 25% vested — matching OpenZeppelin-style cliff semantics).
 *
 * Cancellation freezes the curve: `cancelledAt` becomes the effective end of
 * accrual, so the vested amount stops growing even if queried with a later
 * `nowSeconds`. Previously vested funds stay claimable.
 *
 * One deliberate difference from the chain is documented at the
 * degenerate-schedule guard below: this function cannot return a `Result`, so
 * where `vested_amount` returns `Err(InvalidSchedule)` this returns `0`.
 */

export type VestingStream = {
  totalAmount: bigint;
  startTs: bigint;
  cliffTs: bigint;
  endTs: bigint;
  cancelled: boolean;
  cancelledAt?: bigint;
};

export function computeVested(stream: VestingStream, nowSeconds: bigint): bigint {
  const { totalAmount, startTs, cliffTs, endTs, cancelled } = stream;
  const cancelledAt = stream.cancelledAt;

  if (totalAmount <= 0n) return 0n;

  // A cancelled stream stops accruing at the moment of cancellation.
  const effectiveNow =
    cancelled && cancelledAt !== undefined && cancelledAt < nowSeconds ? cancelledAt : nowSeconds;

  // Branch order mirrors `math.rs::vested_amount` exactly, and the order is
  // load-bearing. There, `now >= end_ts` is checked *before* the duration guard,
  // so a schedule whose end precedes its start still vests in full once `now`
  // passes `endTs`. An earlier revision of this file tested the degenerate case
  // first, and therefore returned 0 for that same input — the UI disagreeing
  // with the chain about whether an impossible stream had vested.
  if (effectiveNow < cliffTs) return 0n;
  if (effectiveNow >= endTs) return totalAmount;

  // On chain this is `Err(InvalidSchedule)`: a schedule that cannot be linear
  // vests nothing, loudly. This helper is called from a render path and cannot
  // return a Result, so it fails *closed* with 0 rather than `totalAmount`. The
  // direction is the point — a display bug may under-report what a recipient can
  // claim, and must never over-report it.
  if (endTs <= startTs) return 0n;

  if (effectiveNow <= startTs) return 0n;

  return (totalAmount * (effectiveNow - startTs)) / (endTs - startTs);
}
