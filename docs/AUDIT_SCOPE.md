# Audit scope

## 0. Purpose of this document

To let an auditor start on line one without a discovery call, and to make the
things that are *already known* impossible to report as surprises. Anything in §6
that an auditor would otherwise spend time finding is time that was not spent on
§5.

---

## 1. The artefact

| | |
|---|---|
| Repository | `https://github.com/bulkhead-labs/bulkhead` |
| Component | the Solana program in `programs/bulkhead` |
| Language | Rust, `edition 2021`, MSRV **1.84.0** (pinned in `rust-toolchain.toml`) |
| Framework | Anchor **0.31.1** (exact pin) |
| Solana crates | **2.1.21** (exact pin) |
| Build | `anchor build` / `cargo build-sbf`, always `--locked` |
| On-chain program LOC | **1,841 code / 2,812 total across 10 files** |
| Instructions | 23, across 20 Anchor accounts contexts |
| Error variants | 37, all reachable, codes grouped 60xx/61xx/62xx/63xx |
| State | pre-devnet. **No deployment. No users. No TVL.** |

The LOC figure is the required field on the application and is reproducible:

```bash
node scripts/loc.mjs        # code excludes blanks and comments
```

`Cargo.lock` is committed, every build uses `--locked`, and
`docs/DEPENDENCY_PINS.md` records exactly which upstream versions were pinned and
why. An audit of an artefact that can move is an audit of something else.

---

## 2. In scope — `programs/bulkhead`

| File | Code | Total |
|---|---:|---:|
| `src/instructions/stream.rs` | 543 | 842 |
| `src/instructions/vault.rs` | 436 | 666 |
| `src/state.rs` | 242 | 397 |
| `src/math.rs` | 157 | 243 |
| `src/events.rs` | 139 | 172 |
| `src/lib.rs` | 111 | 202 |
| `src/instructions/protocol.rs` | 101 | 126 |
| `src/errors.rs` | 78 | 92 |
| `src/constants.rs` | 28 | 65 |
| `src/instructions/mod.rs` | 6 | 7 |
| **total** | **1,841** | **2,812** |

Everything in that table is in scope, including the parts that look trivial.
`constants.rs` in particular is 28 lines of compile-time ceilings that
`docs/INVARIANTS.md` §D leans on, so it is worth the ten minutes.

---

## 3. Out of scope, but available

| Component | Code | Why out of scope |
|---|---:|---|
| `tests/bulkhead.test.ts` | 1,540 | a verification artefact; a defect here is a hole in our evidence, not in the program — see §7 |
| `scripts/` (3 files) | 782 | the arithmetic oracle, the LOC counter, the IDL guard |
| `app/` (60 files) | 5,713 | the front end; it holds no keys and the program validates everything it sends |

The front end is genuinely out of scope for a *fund-safety* review, but it is not
irrelevant to the engagement: a client that misrenders a policy is how an operator
signs something they did not intend. If budget allows, the highest-value
off-chain question is whether the UI's "what you are about to sign" summary is
derived from the same data the program will enforce.

---

## 4. The property that matters

Everything else is supporting detail. This is what the grant is being asked to
attack:

> **A compromised `authority` key can grief, but cannot steal.**

Concretely:

1. It cannot move funds that are committed to a live stream.
2. It cannot direct any payout to an address of its choosing.
3. It cannot lift a guardian freeze, and cannot replace the guardian while frozen.
4. Recipients can always withdraw what they have already earned — during a pause,
   during a freeze, and after the authority is renounced.

Claims 1–3 are the firewall. Claim 4 is the promise that the firewall is *not*
achieved by locking recipients out. A design that satisfied 1–3 by making
withdrawals stoppable would be a worse product with a cleaner threat model, and
`docs/INVARIANTS.md` §B6 explains why withdrawal deliberately has no `config`
account to consult.

`docs/INVARIANTS.md` decomposes this into individually falsifiable claims, each
with a file-and-function citation. **Please try to falsify them by number** — a
refuted invariant with a reproduction is the single most valuable output this
engagement can produce.

---

## 5. Where we would look first

Ranked by our own uncertainty, not by LOC. An honest audit brief points at the
soft spots.

**5.1 The freeze invariant's totality (invariant B5).**
The rule is "while `vault.frozen`, no instruction signed by `vault.authority`
changes any vault or stream state". It is deliberately **total**, so that it can be
verified by grep rather than by reasoning about each handler's side effects — see
`instructions/vault.rs::guardian_set_frozen`, which carries the table. We removed
three gaps during development (`cancel_stream`, `remove_recipient`,
`set_vault_paused`). The question we want answered is whether the *exemption* list
is right, and specifically whether `transfer_stream` — exempt, because it moves no
funds — can be composed into something that does.

**5.2 Cancellation accounting (invariants A2, C6).**
`cancel_stream` has to release exactly `total_amount - vested` from `outstanding`
while freezing the stream's lifetime payout at `vested`. There is a clock
non-monotonicity clamp in there that was found by fuzzing and not by reading
(`docs/VERIFICATION.md` §3.1). We fixed the instance; the interesting question is
whether the *pattern* — deriving a release amount from a clock read that has
already been used in a different read — occurs anywhere else.

**5.3 Token-2022 boundary (limitation L4).**
The program does not inspect mint extensions. Inbound is defended (`fund_vault`
credits the measured delta with `min_received`); outbound is not, so a transfer-fee
mint silently shortchanges the recipient on payout, and a transfer-hook mint
introduces a CPI we did not intend. We believe this is the largest *unaddressed*
risk in the program, we have written it up rather than left it for discovery, and
we would like a second opinion on whether a `create_vault`-time rejection is the
right fix.

**5.4 The epoch cap's rollover logic (`Vault::projected_epoch_spend` /
`account_epoch_spend`).**
`epoch_start == 0` is treated as "rollover due", which is how a vault that had no
epoch cap enabled at creation can have one enabled later. Off-by-one and
first-epoch errors in cap accounting are classic, it is 30 lines, and it is the
kind of code that is right by accident.

**5.5 `withdraw_stream`'s completion transition.**
`outstanding` is decremented, `active_streams` is decremented, and the status
becomes `Completed` — three bookkeeping updates that must agree with `cancel_stream`
having already made two of them in the cancelled case. This is where invariant A2
lives, and A2 is checked by differential test rather than by proof.

**5.6 What we are *not* asking about.** Arithmetic overflow is not a concern;
`math.rs` is `u128` with checked operations and is differentially tested against an
independent implementation. PCC (prioritisation fee) and compute-unit griefing are
not applicable — no instruction iterates. We are not asking for a review of the
UI's visual design.

---

## 6. Known limitations — please do not file these as findings

Each is already documented with its mitigation or its planned fix. Restating them
here costs one paragraph and saves the engagement a week.

| # | Limitation | Where documented | Status |
|---|---|---|---|
| L1 | Lost guardian key while frozen bricks all authority actions | `THREAT_MODEL.md` T13 | **Accepted.** Recipients are unaffected by design. Mitigation: guardian must be a durable multisig. |
| L2 | `withdraw_unallocated` has no timelock | `THREAT_MODEL.md` T1 | **Accepted for now.** Highest-value proposed change; see `ROADMAP.md`. |
| L3 | Authority can pre-emptively rotate the guardian | `THREAT_MODEL.md` T7 | **Accepted.** Fixing it introduces an unrepairable-guardian failure mode; both are written up. |
| L4 | Mint extensions not inspected | `THREAT_MODEL.md` L4 | **Open, pre-mainnet.** We consider this the largest unaddressed risk. |
| L5 | Single-key upgrade authority pre-mainnet | `ARCHITECTURE.md` §11 | **Open, pre-mainnet.** |
| L6 | `total_deposited` / `total_streamed` / `active_streams` are write-only telemetry | `ARCHITECTURE.md` §3 | **By design.** Never read by a guard; not load-bearing. |

Also disclosed rather than discovered: five error variants that no instruction
could raise were removed, a `Stream.bump` field that was written once and never read
was removed, and one dead-but-unreachable arithmetic branch that was fail-open is
now fail-closed. The reasoning for each is in `docs/VERIFICATION.md` §3.

---

## 7. What we know is not verified

Stated here because it is the first thing a serious auditor checks.

`tests/bulkhead.test.ts` — a bankrun integration suite covering the lifecycle, the
freeze matrix, the allow-list and the authority-rotation regression — has **never
been executed**, because the Anchor CLI is not installed on the development machine
and no `.so` exists. `docs/VERIFICATION.md` §6 lists all of it. The Rust host unit
tests (16, plus Anchor's generated `test_id`) pass, clippy is clean at
`-D warnings`, and the independent arithmetic oracle passes 22/0 — all three were
executed, and the exact commands are in that document.

The practical consequence for scoping: **the behavioural coverage of
`instructions/` and `state.rs` is currently zero.** Those two files are 1,190 of the
1,841 lines. An audit that assumes our integration suite already filters the easy
bugs would be overestimating the starting point, and we would rather say so.

---

## 8. Questions we would like answered

1. Is the freeze invariant's exemption list correct, and is `transfer_stream` safe
   to exempt?
2. Is a total freeze rule the right call, or does totality push complexity somewhere
   worse than selective guarding would?
3. Does the clock-non-monotonicity defect class appear anywhere we have not looked?
4. Is `create_vault`-time rejection of `TransferFee`/`TransferHook` mints the right
   fix for L4, or should the program support transfer-fee mints and account for the
   fee explicitly?
5. Two-step authority handover, no timelock on `withdraw_unallocated`, and a
   guardian that the authority can rotate: is the correct incident response
   ordering documented, and is it achievable by an operator who has just noticed a
   compromise?
6. Is there any instruction ordering in which `outstanding` and
   `vault_token_account.amount` can disagree by more than the fee, i.e. any route by
   which invariant A1 can be broken by a *sequence* of individually valid calls?

---

## 9. Deliverable we are asking for

A written report with, at minimum:

- findings ranked by exploitability and fund impact, each with a reproduction
  (a failing test or an instruction sequence) rather than a description;
- explicit adjudication of each numbered invariant in `docs/INVARIANTS.md`, marked
  *confirmed*, *refuted*, or *not assessable*;
- a verdict on the four containment claims in §4;
- anything in `docs/THREAT_MODEL.md` §4–5 the report considers **mis-rated** — we
  would rather be corrected on a severity than left with a comfortable fiction;
- a re-test after fixes, at the fixed commit.
