# Roadmap

Written as requirements with pass/fail conditions rather than as dates, because the
gates are technical and a date does not tell a reader whether the gate was met.

The honest status line: **the program is pre-devnet.** It is not deployed on any
cluster, holds no funds, and has no users. Everything below is work that must happen
before that changes, ordered by what would hurt most if it were skipped.

---

## Stage 0 — Blockers before any deployment

### 0.1 Execute the test suite that has been written

`tests/bulkhead.test.ts` is 1,540 lines of bankrun integration tests and has **never
been run**, because the Anchor CLI is not installed on the development machine. CI
runs it on Ubuntu. Until a green run exists, the behavioural coverage of
`instructions/` and `state.rs` — 1,190 of the 1,841 program lines — is zero.

**Done when:** `anchor test` passes and the result is committed to
`docs/VERIFICATION.md`.

### 0.2 Make the upgrade authority a multisig with a timelock

A single-key upgrade authority can change every promise in `docs/INVARIANTS.md` in
one transaction, which means the invariant list is currently a description of
intent rather than of the artefact. This is the largest gap between what the
project claims and what it can demonstrate.

**Done when:** `solana program show` reports the upgrade authority as a Squads v4
vault, and the upgrade path has been exercised once on devnet.

### 0.3 Reject transfer-fee and transfer-hook mints at `create_vault`

Limitation L4, and the largest *unaddressed* risk in the program. A
`TransferFeeConfig` mint makes the recipient receive less than the program accounts
for, silently, with the fee borne by the recipient; a `TransferHook` mint runs
third-party code inside every payout and breaks the "exactly one class of CPI"
property the architecture note relies on.

Two designs are on the table, and choosing between them is exactly the kind of
question the audit should answer:

- **(a) Reject at creation.** Inspect the mint's extension data in `create_vault`
  and fail on `TransferFeeConfig` or `TransferHook`. Small, total, and refuses a
  legitimate use case.
- **(b) Support transfer fees and account for them.** Measure the recipient's
  received delta on withdrawal as `fund_vault` already does on deposit, and charge
  the fee to the vault or to the recipient *explicitly* rather than by accident.

(a) is the safer default; (b) is the better product if a treasury genuinely holds a
fee-bearing token. The current inbound asymmetry — measured on the way in,
assumed on the way out — is the thing that must not persist either way.

**Done when:** a `create_vault` call with a fee-bearing mint either fails with a
named error or produces a payout whose accounting matches the recipient's balance
change exactly, and there is a test for it.

### 0.4 Settle the Anchor version family in one pass

`anchor-lang` and `anchor-spl` are pinned to `=0.31.1`; the ten derive and attribute
crates they pull in resolve to `0.31.2`, because `anchor-lang 0.31.1` declares them
with a caret range. The lock records all fourteen exactly and builds are `--locked`,
so this is reproducible — but it is the one version in the tree that nobody chose,
and it is now documented as such in `docs/DEPENDENCY_PINS.md`.

Either outcome is acceptable; leaving it implicit is not. Aligning the whole family to
`0.31.2` (bumping `Anchor.toml`, CI, the Dockerfile and the program manifest together)
is the simpler target, and matching `Anchor.toml`'s existing `0.31.1` is the more
conservative one.

**Done when:** every `anchor-*` crate in `Cargo.lock` is at the version `Anchor.toml`
declares, and the Rust gates in `docs/VERIFICATION.md` §2 have been re-run green
against that lock. It belongs in the first pass with the Anchor CLI present, because
the change is only meaningful if the resulting build is verified rather than assumed.

---

## Stage 1 — Hardening, ordered by value

### 1.1 A timelock on `withdraw_unallocated` (residual T1)

The free balance is currently withdrawable instantly by a compromised authority.
A timelock would turn "the attacker takes the uncommitted balance immediately" into
"the operator has a window to freeze", which is the same shape of defence that the
stream timelock already provides for new commitments.

Not implemented yet, deliberately: adding a delay to the operator's own exit path
introduces a failure mode of its own — an authority that cannot recover funds during
an incident — and it deserves its own design pass and tests rather than a late
addition. The interaction with the freeze matters: a frozen vault must not be able
to have a *pending* withdrawal that executes after the freeze.

**Done when:** withdrawals from a vault require a two-step
`request` → `execute` with a policy-bounded delay, a pending request is cancelled by
a freeze, and the test suite covers the "freeze arrives between request and execute"
interleaving explicitly.

### 1.2 Fail-closed guardian-rotation semantics (residual T7)

Today the authority can rotate the guardian pre-emptively, which neuters the brake
before it is used. Two candidate fixes:

- **Guardian-signed rotation.** Unneutralisable, but a lost guardian becomes
  unrepairable and the vault loses its brake permanently.
- **Authority rotation with a guardian veto.** The authority proposes; the
  incumbent guardian can block while it is live. Keeps the brake repairable and
  keeps the brake real.

The second is preferred on paper and is not obviously correct on paper, which is
the whole reason it is not in this revision. Whichever ships needs the "guardian is
dead, rotation is stuck" case tested, not just the happy path.

### 1.3 Client-side instruction decoding in `app/`

Residual R7 / T14. A compromised front end or RPC can misdescribe what a user is
about to sign; the funds are safe but the user is deceived. The fix is to decode the
instruction the wallet is actually being asked to sign and render *that*, rather
than a model built from a separate RPC read. This is the highest-value off-chain
security work available and it is currently absent.

### 1.4 An on-chain `security.txt`

A contact discoverable from the program account itself, via `solana-security-txt`,
rather than only from the repository. Cheap, and it is the difference between a
researcher who reports and one who gives up.

### 1.5 A runbook for the compromise case

T13/L3 make the ordering of incident response load-bearing, and an ordering that
only exists in a threat-model document has not been tested. It needs to be a
checklist with the exact instructions, the accounts involved, and the failure cases
("what if the freeze transaction itself fails").

---

## Stage 2 — Product, post-audit

### 2.1 Devnet deployment and a live demo vault

A funded devnet vault with several live streams, so that the demo video shows the
real program rather than a mock adapter — which is currently what the front end
uses (`createOnchainAdapter()` throws by design; see `app/README.md`).

### 2.2 Implement `createOnchainAdapter()`

The front end's adapter interface exists and is exercised by 32 tests against a
mock. The on-chain implementation is a declared stub. Wiring it is mostly mechanical
and is the point at which the UI stops being a well-tested prototype.

### 2.3 Stream renewal

A stream is a fixed window. A salary that recurs monthly means creating a stream
every month, which is exactly the operational toil the product exists to remove.
A `extend_stream` or a recurring-schedule primitive is the obvious next feature, and
it needs care: `frozen_vested` and the cancellation semantics are defined in terms
of a single window, and extending a cancelled stream must not be possible.

### 2.4 Batched creation

Payroll is run for N people at once. Currently that is N transactions. A single
instruction creating N streams makes the caps harder to reason about (the epoch cap
must bind the *batch*, not each element) and is a genuinely interesting design
problem, not just plumbing.

### 2.5 A read-only indexer or client-side derivation

`total_deposited`, `total_streamed` and `active_streams` are maintained on-chain
purely so that a client can render a vault without an indexer. If an indexer
appears, those fields become a cost with no benefit and should be reconsidered.

---

## Stage 3 — Explicitly not planned

Recorded so that the answer to "why doesn't it do X" is written down rather than
re-derived.

- **Threshold signatures.** The authority is designed to *be* a Squads v4 vault
  PDA. A second, worse multisig inside a payroll program is two problems.
- **Confidential transfer.** Amounts are public on every other Solana program in
  this category; adding confidentiality would multiply the audit surface and the
  failure modes for a property nobody has asked for.
- **Cross-chain anything.**
- **A governance token.** The protocol fee is capped at 1% by a compile-time
  constant, which is the correct amount of governance for a fee-taking program
  whose fee cannot be changed without an upgrade.
