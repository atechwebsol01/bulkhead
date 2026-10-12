//! Pure arithmetic.
//!
//! Deliberately free of runtime and account types so that it can be unit
//! tested on the host (`cargo test --lib`) and fuzzed independently of the
//! Solana runtime. Everything here is total: no panics, no unchecked casts,
//! no saturating ops masking a bug.

use anchor_lang::prelude::*;

use crate::constants::BPS_DENOMINATOR;
use crate::errors::BulkheadError;

/// The effective vesting start for a new stream.
///
/// A stream can never begin accruing before it becomes executable, otherwise a
/// compromised authority key could back-date a stream and pull months of
/// "already vested" salary out of the vault in a single transaction. Callers
/// pass `max(requested_start, executable_at)`.
#[inline]
pub fn clamp_start(requested_start: i64, executable_at: i64) -> i64 {
    if requested_start > executable_at {
        requested_start
    } else {
        executable_at
    }
}

/// Amount accrued at time `now` for a linear stream with a cliff.
///
/// * `now < cliff_ts` -> 0
/// * `now >= end_ts` -> `total` (exactly, so no dust is ever stranded at the end)
/// * otherwise -> `floor(total * (now - start) / (end - start))`
///
/// The intermediate product is computed in `u128`. With `u64` amounts and a
/// ten-year maximum duration this cannot overflow `u128` for any input the
/// protocol accepts, so the `u128` here is defence in depth rather than a
/// load-bearing bound.
pub fn vested_amount(
    total: u64,
    start_ts: i64,
    cliff_ts: i64,
    end_ts: i64,
    now: i64,
) -> Result<u64> {
    if now < cliff_ts {
        return Ok(0);
    }
    if now >= end_ts {
        return Ok(total);
    }

    let duration = end_ts
        .checked_sub(start_ts)
        .ok_or(BulkheadError::InvalidSchedule)?;
    // Unreachable by construction: `create_stream` requires `end_ts >
    // effective_start` *after* clamping `start_ts` forward to `executable_at`,
    // and a stream's schedule is never mutated afterwards.
    //
    // It is an error rather than a payout because the previous behaviour here —
    // returning the full `total` — was fail-open. Had a future refactor ever
    // broken that creation-time check, a malformed schedule would have paid out
    // an entire stream in a single instruction: the worst outcome available,
    // and a direct violation of the containment property this program exists to
    // provide. A malformed schedule must vest nothing, and returning an error is
    // how that is made unambiguous rather than merely unlikely.
    if duration <= 0 {
        return Err(BulkheadError::InvalidSchedule.into());
    }

    let elapsed = now
        .checked_sub(start_ts)
        .ok_or(BulkheadError::InvalidSchedule)?;
    if elapsed <= 0 {
        return Ok(0);
    }

    let elapsed_u = u128::try_from(elapsed).map_err(|_| BulkheadError::Overflow)?;
    let duration_u = u128::try_from(duration).map_err(|_| BulkheadError::Overflow)?;
    let numerator = u128::from(total)
        .checked_mul(elapsed_u)
        .ok_or(BulkheadError::Overflow)?;
    let vested = numerator / duration_u;
    let bounded = core::cmp::min(vested, u128::from(total));
    Ok(u64::try_from(bounded).map_err(|_| BulkheadError::Overflow)?)
}

/// Protocol fee for a stream, in base units of the vault mint.
///
/// Rounds **down**, always in the payer's favour, so the protocol can never
/// take more than `fee_bps` of an amount.
pub fn fee_amount(amount: u64, fee_bps: u16) -> Result<u64> {
    if fee_bps == 0 {
        return Ok(0);
    }
    let fee = u128::from(amount)
        .checked_mul(u128::from(fee_bps))
        .ok_or(BulkheadError::Overflow)?
        / u128::from(BPS_DENOMINATOR);
    Ok(u64::try_from(fee).map_err(|_| BulkheadError::Overflow)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    const T0: i64 = 1_700_000_000;
    const YEAR: i64 = 365 * 24 * 60 * 60;

    #[test]
    fn nothing_vests_before_the_cliff() {
        let v = vested_amount(1_000, T0, T0 + 100, T0 + 200, T0 + 99).unwrap();
        assert_eq!(v, 0);
    }

    #[test]
    fn cliff_boundary_is_linear_not_a_step() {
        // The cliff is a floor on the *vesting window*, not a discrete event:
        // the amount is computed from `start_ts`, so at the cliff instant the
        // elapsed fraction is 100/200 and half the stream has vested. A
        // designer who wants "nothing at the cliff, then everything" sets
        // `start_ts == cliff_ts`, which is a supported configuration. The point
        // of this test is that the two are independent knobs.
        //
        // The previous name for this test asserted the opposite of its own
        // assertion.
        let v = vested_amount(1_000, T0, T0 + 100, T0 + 200, T0 + 100).unwrap();
        assert_eq!(v, 500);
    }

    #[test]
    fn half_way_is_half() {
        let v = vested_amount(1_000_000, T0, T0, T0 + 2_000, T0 + 1_000).unwrap();
        assert_eq!(v, 500_000);
    }

    #[test]
    fn fully_vested_at_end() {
        let v = vested_amount(1_000_000, T0, T0, T0 + YEAR, T0 + YEAR).unwrap();
        assert_eq!(v, 1_000_000);
    }

    #[test]
    fn fully_vested_after_end() {
        let v = vested_amount(1_000_000, T0, T0, T0 + YEAR, T0 + YEAR * 10).unwrap();
        assert_eq!(v, 1_000_000);
    }

    #[test]
    fn an_instant_stream_is_fully_vested_at_its_instant() {
        // `now >= end_ts` short-circuits to `total` before any division, so a
        // zero-length schedule pays out in full at its own instant. Such a
        // schedule cannot be created — `create_stream` requires
        // `end_ts > effective_start` — so this documents the end-of-window
        // branch rather than a reachable protocol state.
        let v = vested_amount(500, T0, T0, T0, T0).unwrap();
        assert_eq!(v, 500);
    }

    #[test]
    fn before_the_cliff_short_circuits_before_any_arithmetic() {
        // `now < cliff_ts` is checked first and returns 0 without touching
        // `start_ts` or `end_ts`, so an inconsistent schedule cannot produce a
        // payout merely by being observed before its cliff.
        let v = vested_amount(500, T0, T0, T0, T0 - 1).unwrap();
        assert_eq!(v, 0);
    }

    #[test]
    fn degenerate_schedule_errors_rather_than_paying_everything() {
        // `end <= start` with `now` already inside the window. Creation-time
        // validation makes this unreachable, which is precisely why the
        // behaviour matters: the fail-closed answer must be an error, never
        // `total`.
        let err = vested_amount(500, T0 + 100, T0, T0 + 50, T0 + 10);
        assert!(err.is_err(), "degenerate schedule paid out: {err:?}");
    }

    #[test]
    fn rounding_always_favours_the_vault() {
        // 3 seconds of a 7-second stream over 10 units = 4.28... units
        let v = vested_amount(10, T0, T0, T0 + 7, T0 + 3).unwrap();
        assert_eq!(v, 4);
    }

    #[test]
    fn never_exceeds_total_near_the_end() {
        let v = vested_amount(10, T0, T0, T0 + 7, T0 + 6).unwrap();
        assert_eq!(v, 8);
        assert!(v <= 10);
    }

    #[test]
    fn u64_max_amount_does_not_overflow() {
        let v = vested_amount(u64::MAX, T0, T0, T0 + 10, T0 + 5).unwrap();
        // Integer floor of MAX/2
        assert_eq!(v, u64::MAX / 2);
    }

    #[test]
    fn ten_year_maximum_duration_with_u64_max_amount() {
        let v = vested_amount(u64::MAX, T0, T0, T0 + 10 * YEAR, T0 + 5 * YEAR).unwrap();
        assert_eq!(v, u64::MAX / 2);
    }

    #[test]
    fn monotonic_non_decreasing_over_time() {
        let total = 1_000_000_007u64;
        let mut last = 0u64;
        for step in 0..=1000i64 {
            let now = T0 + step * (YEAR / 1000);
            let v = vested_amount(total, T0, T0 + 10, T0 + YEAR, now).unwrap();
            assert!(v >= last, "vesting went backwards at step {step}");
            assert!(v <= total, "vesting exceeded total at step {step}");
            last = v;
        }
        assert_eq!(last, total);
    }

    #[test]
    fn fee_is_capped_by_the_rate() {
        assert_eq!(fee_amount(1_000_000, 100).unwrap(), 10_000); // 1% of 1e6
        assert_eq!(fee_amount(1_000_000, 0).unwrap(), 0);
        assert_eq!(fee_amount(0, 100).unwrap(), 0);
        assert_eq!(fee_amount(1, 100).unwrap(), 0); // rounds down
    }

    #[test]
    fn fee_never_exceeds_amount() {
        for amount in [0u64, 1, 7, 99, 10_000, 123_456_789, u64::MAX] {
            for bps in [0u16, 1, 25, 50, 100] {
                let fee = fee_amount(amount, bps).unwrap();
                assert!(fee <= amount, "fee {fee} > amount {amount} at {bps}bps");
            }
        }
    }

    #[test]
    fn clamp_start_picks_the_later_of_the_two() {
        assert_eq!(clamp_start(T0, T0 + 10), T0 + 10);
        assert_eq!(clamp_start(T0 + 100, T0 + 10), T0 + 100);
        assert_eq!(clamp_start(T0, T0), T0);
    }
}
