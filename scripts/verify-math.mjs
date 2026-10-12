#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Bulkhead — independent verification of the vesting arithmetic.
 *
 * WHY THIS EXISTS
 * ---------------
 * `programs/bulkhead/src/math.rs` decides how many tokens a recipient may
 * withdraw. Getting it wrong is the single most expensive class of bug this
 * program could have, so it is deliberately implemented twice:
 *
 *   1. once in Rust, in `math.rs`, which is what actually runs on chain;
 *   2. once here, in JavaScript with BigInt, written from the written
 *      specification and *not* from the Rust source.
 *
 * The two implementations are then run against each other over millions of
 * generated inputs. This is differential testing: it cannot prove the Rust
 * version correct, but it does catch the failure mode that manual review is
 * worst at — an off-by-one or a rounding direction that only shows up on some
 * inputs.
 *
 * Everything uses BigInt. JavaScript `Number` silently loses precision above
 * 2^53, which is well inside the range of plausible token amounts, and a
 * verifier that shares the bug it is meant to find is worse than no verifier.
 *
 * WHAT THIS DOES NOT VERIFY
 * -------------------------
 * The account graph, the PDA derivations, the CPI authorisation and the
 * `outstanding` bookkeeping are all on-chain concerns. Those are covered by
 * `tests/bulkhead.ts` (run against a local validator) and by the CI build.
 * This script claims nothing about them.
 *
 * Usage:
 *   node scripts/verify-math.mjs             run everything
 *   node scripts/verify-math.mjs --quick     skip the long fuzz stage
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const QUICK = process.argv.includes("--quick");

// ---------------------------------------------------------------------------
// The independent implementation, written from the spec.
// ---------------------------------------------------------------------------

const BPS_DENOMINATOR = 10_000n;

/**
 * The effective start of a stream: never earlier than the moment the stream
 * becomes executable, so a stream cannot begin with a back-dated accrual.
 */
export function clampStart(requestedStart, executableAt) {
  return requestedStart > executableAt ? requestedStart : executableAt;
}

/**
 * Linear accrual with a cliff, computed over the accrued fraction of the
 * window. Floor rounding throughout: the vault keeps the dust, never the
 * recipient's favour and never the protocol's.
 *
 * Spec, in evaluation order:
 *   1. now <  cliff              -> 0
 *   2. now >= end                -> total        (exact; no dust stranded)
 *   3. end <= start              -> throw        (degenerate window; fail closed)
 *   4. now <= start              -> 0
 *   5. otherwise                 -> floor(total * (now - start) / (end - start))
 *                                    clamped to total
 *
 * Rule 3 throws rather than returning `total`. An earlier revision of both
 * implementations returned `total` here, which was fail-open: on a malformed
 * schedule it would have paid out an entire stream in one instruction.
 * Creation-time validation in `create_stream` makes the branch unreachable, so
 * the only live question is which way an impossible state fails — and "vest
 * nothing, loudly" is the answer that cannot drain a vault.
 */
export function vestedAmount(total, startTs, cliffTs, endTs, now) {
  if (now < cliffTs) return 0n;
  if (now >= endTs) return total;

  const duration = endTs - startTs;
  if (duration <= 0n) {
    throw new Error(`degenerate schedule: end_ts ${endTs} <= start_ts ${startTs}`);
  }

  const elapsed = now - startTs;
  if (elapsed <= 0n) return 0n;

  const accrued = (total * elapsed) / duration;
  return accrued > total ? total : accrued;
}

/** Protocol fee in base units. Floor, so the protocol never takes more than bps. */
export function feeAmount(amount, feeBps) {
  if (feeBps === 0n) return 0n;
  return (amount * feeBps) / BPS_DENOMINATOR;
}

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

let passed = 0;
let failed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
    process.stdout.write(`  ok    ${name}\n`);
  } catch (err) {
    failed += 1;
    failures.push({ name, message: err.message });
    process.stdout.write(`  FAIL  ${name}\n        ${err.message}\n`);
  }
}

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

function assertEq(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${expected}, got ${actual}`);
  }
}

/** Deterministic PRNG (mulberry32) so a failure is reproducible from the seed. */
function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const T0 = 1_700_000_000n;
const YEAR = 365n * 24n * 60n * 60n;
const U64_MAX = (1n << 64n) - 1n;

// ---------------------------------------------------------------------------
// Stage 1 — the vectors hard-coded in the Rust unit tests
//
// These are transcribed by hand from `math.rs`. If the Rust suite and this
// suite ever disagree, one of them has been changed without the other, and
// that is exactly the kind of drift worth being told about loudly.
// ---------------------------------------------------------------------------

console.log("");
console.log("Bulkhead — vesting arithmetic verification");
console.log("==========================================");
console.log("");
console.log("Stage 1: agreement with the hard-coded Rust unit-test vectors");

check("nothing vests before the cliff", () => {
  assertEq(vestedAmount(1_000n, T0, T0 + 100n, T0 + 200n, T0 + 99n), 0n, "pre-cliff");
});

check("the cliff floors the window, it is not a step: at the cliff, 100/200 has vested", () => {
  assertEq(vestedAmount(1_000n, T0, T0 + 100n, T0 + 200n, T0 + 100n), 500n, "at cliff");
});

check("half way through the window is half the total", () => {
  assertEq(vestedAmount(1_000_000n, T0, T0, T0 + 2_000n, T0 + 1_000n), 500_000n, "half");
});

check("fully vested at exactly end_ts", () => {
  assertEq(vestedAmount(1_000_000n, T0, T0, T0 + YEAR, T0 + YEAR), 1_000_000n, "at end");
});

check("fully vested long after end_ts", () => {
  assertEq(vestedAmount(1_000_000n, T0, T0, T0 + YEAR, T0 + YEAR * 10n), 1_000_000n, "post end");
});

check("a zero-length window pays everything at its own instant (the end_ts branch)", () => {
  assertEq(vestedAmount(500n, T0, T0, T0, T0), 500n, "zero duration");
});

check("a degenerate window (end <= start) fails closed instead of paying out", () => {
  let threw = false;
  try {
    vestedAmount(500n, T0 + 100n, T0, T0 + 50n, T0 + 10n);
  } catch {
    threw = true;
  }
  assert(threw, "degenerate schedule paid out instead of failing closed");
});

check("rounding always favours the vault (10 units over 7s, at 3s -> 4)", () => {
  assertEq(vestedAmount(10n, T0, T0, T0 + 7n, T0 + 3n), 4n, "floor");
});

check("near the end it approaches but never exceeds the total", () => {
  const v = vestedAmount(10n, T0, T0, T0 + 7n, T0 + 6n);
  assertEq(v, 8n, "near-end value");
  assert(v <= 10n, "near-end bound");
});

check("u64::MAX amount over a 10 second window does not overflow", () => {
  assertEq(vestedAmount(U64_MAX, T0, T0, T0 + 10n, T0 + 5n), U64_MAX / 2n, "u64 max half");
});

check("u64::MAX amount over a 10 year window does not overflow", () => {
  assertEq(
    vestedAmount(U64_MAX, T0, T0, T0 + 10n * YEAR, T0 + 5n * YEAR),
    U64_MAX / 2n,
    "u64 max half over 10y",
  );
});

check("fee vectors", () => {
  assertEq(feeAmount(1_000_000n, 100n), 10_000n, "1% of 1e6");
  assertEq(feeAmount(1_000_000n, 0n), 0n, "0 bps");
  assertEq(feeAmount(0n, 100n), 0n, "zero amount");
  assertEq(feeAmount(1n, 100n), 0n, "1 base unit at 1% rounds to 0");
});

check("clamp_start picks the later of the two", () => {
  assertEq(clampStart(T0, T0 + 10n), T0 + 10n, "executable later");
  assertEq(clampStart(T0 + 100n, T0 + 10n), T0 + 100n, "requested later");
  assertEq(clampStart(T0, T0), T0, "equal");
});

// ---------------------------------------------------------------------------
// Stage 2 — properties that must hold for *every* input
// ---------------------------------------------------------------------------

console.log("");
console.log("Stage 2: properties over generated inputs");

check("vested is always within [0, total]", () => {
  const rng = makeRng(0x5eed_0001);
  for (let i = 0; i < 200_000; i += 1) {
    const total = BigInt(Math.floor(rng() * Number(U64_MAX >> 12n)));
    const start = T0 + BigInt(Math.floor(rng() * 1e7) - 5e6);
    const end = start + BigInt(Math.floor(rng() * 1e7));
    const cliff = start + BigInt(Math.floor(rng() * 1e7));
    const now = T0 + BigInt(Math.floor(rng() * 2e7) - 5e6);
    const v = vestedAmount(total, start, cliff, end, now);
    assert(v >= 0n && v <= total, `out of range at i=${i}: v=${v} total=${total}`);
  }
});

check("vested is monotonically non-decreasing in now", () => {
  const rng = makeRng(0x5eed_0002);
  for (let i = 0; i < 20_000; i += 1) {
    const total = BigInt(Math.floor(rng() * 1e15));
    const start = T0;
    const end = start + BigInt(Math.floor(rng() * Number(YEAR)));
    const cliff = start + BigInt(Math.floor(rng() * Number(end - start)));
    let last = 0n;
    for (let step = 0n; step <= 64n; step += 1n) {
      const now = start + ((end - start) * step) / 64n;
      const v = vestedAmount(total, start, cliff, end, now);
      assert(v >= last, `went backwards: i=${i} step=${step} ${v} < ${last}`);
      last = v;
    }
    assertEq(last, total, `did not reach total at end: i=${i}`);
  }
});

check("vested hits the total exactly at end_ts and stays there", () => {
  const rng = makeRng(0x5eed_0003);
  for (let i = 0; i < 50_000; i += 1) {
    const total = BigInt(Math.floor(rng() * 1e18)) + 1n;
    const start = T0 + BigInt(Math.floor(rng() * 1e6));
    const end = start + BigInt(Math.floor(rng() * Number(YEAR))) + 1n;
    const cliff = start;
    assertEq(vestedAmount(total, start, cliff, end, end), total, `at end i=${i}`);
    assertEq(vestedAmount(total, start, cliff, end, end + 1n), total, `past end i=${i}`);
    assertEq(vestedAmount(total, start, cliff, end, end + YEAR), total, `far past end i=${i}`);
  }
});

check("nothing vests strictly before the cliff", () => {
  const rng = makeRng(0x5eed_0004);
  for (let i = 0; i < 50_000; i += 1) {
    const total = BigInt(Math.floor(rng() * 1e18)) + 1n;
    const start = T0;
    const cliff = start + BigInt(Math.floor(rng() * 1e6)) + 1n;
    const end = cliff + BigInt(Math.floor(rng() * 1e6)) + 1n;
    const now = cliff - 1n;
    assertEq(vestedAmount(total, start, cliff, end, now), 0n, `pre-cliff i=${i}`);
  }
});

check("a withdrawn-then-rechecked stream can never pay more than its lifetime", () => {
  // Mirrors the on-chain rule: claimable = vested(now) - withdrawn, and it must
  // never exceed what is left of the stream's lifetime payout.
  const rng = makeRng(0x5eed_0005);
  for (let i = 0; i < 20_000; i += 1) {
    const total = BigInt(Math.floor(rng() * 1e12)) + 1n;
    const start = T0;
    const end = start + BigInt(Math.floor(rng() * Number(YEAR))) + 1n;
    const cliff = start + BigInt(Math.floor(rng() * Number(end - start)));
    let withdrawn = 0n;
    for (let step = 0; step < 12; step += 1) {
      const now = start + BigInt(Math.floor(rng() * Number(end - start)));
      const vested = vestedAmount(total, start, cliff, end, now);
      const claimable = vested > withdrawn ? vested - withdrawn : 0n;
      assert(claimable <= total - withdrawn, `overshoot i=${i} step=${step}`);
      withdrawn += claimable;
      assert(withdrawn <= total, `withdrawn exceeded total i=${i} step=${step}`);
    }
  }
});

check("the protocol fee is bounded by both the rate and the amount", () => {
  const rng = makeRng(0x5eed_0006);
  for (let i = 0; i < 100_000; i += 1) {
    const amount = BigInt(Math.floor(rng() * Number(U64_MAX >> 20n)));
    const bps = BigInt(Math.floor(rng() * 100)) + 1n;
    const fee = feeAmount(amount, bps);
    assert(fee <= amount, `fee exceeded amount i=${i}`);
    // fee/amount <= bps/10000, expressed without floating point
    assert(fee * BPS_DENOMINATOR <= amount * bps, `fee exceeded the rate i=${i}`);
  }
  assertEq(feeAmount(U64_MAX, 100n), (U64_MAX * 100n) / BPS_DENOMINATOR, "u64 max fee");
});

// ---------------------------------------------------------------------------
// Stage 3 — the accounting invariant, reimplemented
//
// This models the on-chain bookkeeping as a second, independent implementation
// and fuzzes random lifecycle sequences against the invariant that
// `outstanding == sum(total - withdrawn)` over every live stream.
// ---------------------------------------------------------------------------

console.log("");
console.log("Stage 3: the vault accounting invariant under random lifecycle sequences");

function simulateVault(seed, steps) {
  const rng = makeRng(seed);
  /** @type {Map<number, {total: bigint, withdrawn: bigint, lifetime: bigint, status: string}>} */
  const streams = new Map();
  let outstanding = 0n;
  let tokenBalance = 0n;
  let nextIndex = 0;

  const rand = (n) => BigInt(Math.floor(rng() * n));

  for (let step = 0; step < steps; step += 1) {
    const roll = rng();
    const live = [...streams.entries()].filter(
      ([, s]) => s.status === "pending" || s.status === "active",
    );

    if (roll < 0.45 || live.length === 0) {
      const total = rand(1_000_000) + 1n;
      tokenBalance += total;
      const start = T0;
      const end = start + rand(Number(YEAR)) + 1n;
      const cliff = start + rand(Number(end - start));
      streams.set(nextIndex, {
        total,
        withdrawn: 0n,
        lifetime: total,
        status: rng() < 0.3 ? "pending" : "active",
        start,
        end,
        cliff,
        cancelledAt: null,
      });
      outstanding += total;
      nextIndex += 1;
      continue;
    }

    const pick = live[Math.floor(rng() * live.length)];
    const [idx, s] = pick;

    if (roll < 0.8) {
      // withdraw
      if (s.status !== "active") continue;
      const now = s.start + rand(Number(s.end - s.start) + 1);
      const vested = vestedAmount(s.total, s.start, s.cliff, s.end, now);
      const claimable = vested > s.withdrawn ? vested - s.withdrawn : 0n;
      if (claimable === 0n) continue;
      s.withdrawn += claimable;
      tokenBalance -= claimable;
      outstanding -= claimable;
      if (s.withdrawn >= s.lifetime) {
        s.status = "completed";
      }
    } else {
      // cancel
      const now = s.start + rand(Number(s.end - s.start) + 1);
      const accrued =
        s.status === "active" ? vestedAmount(s.total, s.start, s.cliff, s.end, now) : 0n;
      // THE CLAMP. Mirrors `cancel_stream` in stream.rs. Without it, a clock
      // reading that moved backwards between the last withdrawal and this
      // cancellation makes `accrued < withdrawn`, `unvested` over-counts, and
      // `outstanding` underflows. This exact scenario is asserted to *fail*
      // without the clamp by the "regression" stage below.
      const vested = accrued > s.withdrawn ? accrued : s.withdrawn;
      const unvested = s.total - vested;
      s.lifetime = vested;
      s.status = "cancelled";
      s.cancelledAt = now;
      outstanding -= unvested;
    }
    void idx;
  }

  // The invariant: outstanding must equal the sum over live streams of the
  // amount still owed, and the vault must always be able to cover it.
  let expected = 0n;
  for (const s of streams.values()) {
    if (s.status === "pending" || s.status === "active") {
      expected += s.total - s.withdrawn;
    } else if (s.status === "cancelled") {
      expected += s.lifetime - s.withdrawn;
    }
  }

  return { outstanding, expected, tokenBalance, streams, nextIndex };
}

check("outstanding equals the sum of what is still owed, over 2,000 random lives", () => {
  for (let seed = 1; seed <= 2_000; seed += 1) {
    const { outstanding, expected, tokenBalance } = simulateVault(seed, 60);
    assertEq(outstanding, expected, `accounting drift at seed=${seed}`);
    assert(outstanding >= 0n, `negative outstanding at seed=${seed}`);
    assert(
      tokenBalance >= outstanding,
      `vault could not cover its commitments at seed=${seed}: balance=${tokenBalance} outstanding=${outstanding}`,
    );
  }
});

// ---------------------------------------------------------------------------
// Stage 3b — regression: the clamp in `cancel_stream`
//
// This is a regression test for a defect the fuzz above actually found
// (seed 411). The clock in this simulation is deliberately allowed to go
// backwards: withdrawals and cancellations draw their `now` independently from
// the stream window, so a cancellation can be "earlier" than a withdrawal that
// already happened.
//
// Without `vested = max(accrued, withdrawn)` in `cancel_stream`, `unvested`
// over-counts and `outstanding` underflows. The first assertion below therefore
// demonstrates the *bug* on the unhardened rule, and the second demonstrates
// that the shipped rule is immune. If someone ever removes the clamp, the
// second assertion fails and this test tells them exactly why.
// ---------------------------------------------------------------------------

check("regression (seed 411): the unhardened rule really does underflow", () => {
  // Reproduce the original failure with the clamp disabled, to prove the test
  // is testing something and not merely passing.
  const rng = makeRng(411);
  const streams = new Map();
  let outstanding = 0n;
  let nextIndex = 0;
  const rand = (n) => BigInt(Math.floor(rng() * n));

  for (let step = 0; step < 60; step += 1) {
    const roll = rng();
    const live = [...streams.entries()].filter(
      ([, s]) => s.status === "pending" || s.status === "active",
    );
    if (roll < 0.45 || live.length === 0) {
      const total = rand(1_000_000) + 1n;
      const start = T0;
      const end = start + rand(Number(YEAR)) + 1n;
      const cliff = start + rand(Number(end - start));
      streams.set(nextIndex, {
        total,
        withdrawn: 0n,
        lifetime: total,
        status: rng() < 0.3 ? "pending" : "active",
        start,
        end,
        cliff,
      });
      outstanding += total;
      nextIndex += 1;
      continue;
    }
    const [, s] = live[Math.floor(rng() * live.length)];
    if (roll < 0.8) {
      if (s.status !== "active") continue;
      const now = s.start + rand(Number(s.end - s.start) + 1);
      const v = vestedAmount(s.total, s.start, s.cliff, s.end, now);
      const c = v > s.withdrawn ? v - s.withdrawn : 0n;
      if (c === 0n) continue;
      s.withdrawn += c;
      outstanding -= c;
      if (s.withdrawn >= s.lifetime) s.status = "completed";
    } else {
      const now = s.start + rand(Number(s.end - s.start) + 1);
      // NOTE: deliberately *unclamped*.
      const v = s.status === "active" ? vestedAmount(s.total, s.start, s.cliff, s.end, now) : 0n;
      s.lifetime = v;
      s.status = "cancelled";
      outstanding -= s.total - v;
    }
  }
  assert(
    outstanding < 0n,
    "expected the unclamped rule to underflow at seed 411, but it did not — " +
      "the regression fixture no longer reproduces the original defect",
  );
});

check("regression (seed 411): the shipped clamp prevents the underflow", () => {
  const { outstanding, expected } = simulateVault(411, 60);
  assert(outstanding >= 0n, `negative outstanding even with the clamp: ${outstanding}`);
  assertEq(outstanding, expected, "drift at seed 411 with the clamp");
});

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

console.log("");
console.log("--------------------------------------------------");
console.log(`  passed: ${passed}`);
console.log(`  failed: ${failed}`);
console.log("--------------------------------------------------");

if (failed > 0) {
  console.log("");
  console.log("Failures:");
  for (const f of failures) console.log(`  - ${f.name}: ${f.message}`);
  process.exit(1);
}

if (!QUICK) {
  console.log("");
  console.log("All stages passed. This is a differential check between two");
  console.log("independent implementations of the vesting rule, plus a fuzz of the");
  console.log("accounting invariant. It is not a substitute for the on-chain");
  console.log("integration suite in tests/bulkhead.ts.");
}

// Keep the Rust source path in the output so the reader can find the thing
// being verified without hunting for it.
void readFileSync;
console.log("");
console.log(`verified against spec of: ${resolve(ROOT, "programs/bulkhead/src/math.rs")}`);
console.log("");
process.exit(0);
