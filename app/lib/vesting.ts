/**
 * Vesting math. This is the single source of truth for "how much has this
 * stream earned so far" and intentionally mirrors the on-chain implementation:
 * linear, integer floor division, no floating point anywhere.
 *
 * Linear vesting between `startTs` and `endTs` with an optional `cliffTs`.
 * Nothing is claimable before the cliff; at/after the cliff the curve is linear
 * from `startTs` (so a stream 25% through its schedule that has just cleared its
 * cliff is 25% vested — matching OpenZeppelin-style cliff semantics).
 *
 * Cancellation freezes the curve: `cancelledAt` becomes the effective end of
 * accrual, so the vested amount stops growing even if queried with a later
 * `nowSeconds`. Previously vested funds stay claimable.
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

  if (effectiveNow < cliffTs) return 0n;

  // Degenerate schedule: zero (or inverted) duration vests in full at start.
  if (endTs <= startTs) return effectiveNow >= startTs ? totalAmount : 0n;

  if (effectiveNow >= endTs) return totalAmount;
  if (effectiveNow <= startTs) return 0n;

  return (totalAmount * (effectiveNow - startTs)) / (endTs - startTs);
}
