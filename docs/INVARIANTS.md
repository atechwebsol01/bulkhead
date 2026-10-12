# Invariants

This file states the properties Bulkhead claims to hold, where each is enforced,
and what would have to be true for it to break. It is written to be *falsified*:
an auditor should be able to read a numbered claim, jump to the cited line, and
find either the guard or a counterexample.

Notation: `amount` is `vault_token_account.amount`; `outstanding` is
`Vault::outstanding`; "live" stream means `Pending`, `Active` or `Cancelled` —
i.e. one whose account has not been closed.

---

## A. Accounting and solvency

### A1 — The vault is always solvent against its own promises

> For every vault, at every instruction boundary: `amount >= outstanding`.

**Where.** Increasing `outstanding` happens in exactly one place:
`create_stream` (`instructions/stream.rs`, step 5). Immediately before it, step 7
requires `available >= total_amount + fee`, where `available = amount -
outstanding`. Therefore after the instruction:

```
amount'      = amount - fee
outstanding' = outstanding + total_amount
available'   = amount' - outstanding' = available - fee - total_amount >= 0
```

Every other writer of `outstanding` (`withdraw_stream`, `cancel_stream`) only
*decreases* it, and both subtract with `checked_sub(..).ok_or(InvariantViolated)`
rather than saturating — so a bookkeeping bug surfaces as a named error instead
of silently poisoning the value.

**Why the fee is inside the same guard.** The protocol fee is the only token
outflow that `create_stream` performs. If it were checked separately, a stream
could be committed against a balance that the fee then ate. Checking the sum once
makes step 7 a single, total precondition.

**What breaks it.** A future instruction that writes `outstanding` without the
`available` precondition, or a `close_stream` that returns tokens to the vault
without a matching `outstanding` credit. `close_stream` deliberately moves *no*
tokens — it only reclaims rent — so it is not a counterexample.

### A2 — `outstanding` is exactly the sum of what is still owed

> `outstanding == Σ_live (lifetime_payout(stream) - withdrawn(stream))`

where `lifetime_payout` is `frozen_vested` for a cancelled stream and
`total_amount` otherwise.

**Where.** The three writers move in step:

| Instruction | Change to `outstanding` |
|---|---|
| `create_stream` | `+= total_amount` (nothing withdrawn yet) |
| `cancel_stream` | `-= total_amount - vested` (the unvested remainder is released) |
| `withdraw_stream` | `-= claimable` |

Over a cancelled stream's life the two reductions sum to `total_amount -
withdrawn_at_cancel`, and the withdrawals that follow remove exactly the frozen
remainder — so the total removal equals `total_amount - withdrawn`, which is the
stream's contribution on creation. **Checked empirically**: stage 3 of
`scripts/verify-math.mjs` runs this identity over 2,000 randomly generated vault
lives.

### A3 — A stream can never pay out more than it owes

> `withdrawn <= lifetime_payout` for every stream, at all times.

**Where.** `withdraw_stream` computes `claimable = vested.saturating_sub(withdrawn)`
and `vested_at` is bounded by `lifetime_payout` by construction (invariant C5).
`cancel_stream` computes `vested = max(accrued, withdrawn)` before writing
`frozen_vested`, so a cancellation can never set the lifetime payout *below* what
has already been paid — which is precisely the seed-411 defect documented in
`docs/VERIFICATION.md`.

### A4 — Free balance is never stored

> `available := amount - outstanding`, recomputed on every use; no field caches it.

**Where.** `Vault::available_from` (`state.rs`) is the only definition, and it is
called at each point of use in `create_stream` and `withdraw_unallocated`. There
is no `Vault.available` field.

**Consequence, stated deliberately.** If a third party transfers tokens directly
to a vault's token account, the surplus becomes immediately spendable. That is
the intended behaviour, not an accounting hole: a stored balance would drift on
every unsolicited deposit, and drift in the *under*-counting direction would
strand real tokens. Deriving the value makes the wrong answer unrepresentable.

---

## B. Key separation — the containment property

This is the property the project exists to provide, so it is stated as claims
that can be individually attacked.

### B1 — A compromised authority cannot touch funds that are committed

> The authority can withdraw only `amount - outstanding`. Everything promised to
> a live stream is unreachable by `withdraw_unallocated`.

**Where.** `withdraw_unallocated` (`instructions/vault.rs`) recomputes `available`
and requires `available >= amount` before transferring. There is no instruction
that lets the authority move committed funds anywhere.

### B2 — Committed funds can only ever reach the stream's own recipient

> Every token outflow is constrained to a destination derived from the stream,
> not chosen by the caller.

**Where.** Three outflows exist, and all three are constrained:

| Outflow | Destination constraint |
|---|---|
| `withdraw_stream` | `token::authority = recipient` **and** `stream.recipient == recipient.key()` |
| `create_stream` fee | `treasury.owner == config.fee_treasury` and `treasury.mint == mint` |
| `withdraw_unallocated` | `token::authority = authority` (the authority cannot redirect to a third party) |

The `withdraw_stream` pairing is the load-bearing one: the destination account
must be owned by the signing recipient *and* the signer must equal the stored
recipient. A compromised authority cannot substitute a recipient account,
because it never signs `withdraw_stream` at all — the recipient does.

### B3 — The authority cannot lift a guardian freeze

> `vault.frozen` is written only by `guardian_set_frozen`, which requires
> `vault.guardian` as signer.

**Where.** `guardian_set_frozen` is the sole writer of `frozen` in either
direction. Every authority-signed handler additionally carries
`require!(!vault.frozen, VaultFrozen)`, so the authority cannot act around the
brake either — see B5.

### B4 — The authority cannot replace the guardian mid-incident

> `set_guardian` requires `!vault.frozen`.

**Where.** `set_guardian` (`instructions/vault.rs`). Without this, the sequence
"guardian freezes → authority rotates the guardian to itself → unfreeze" would
defeat the brake entirely, and a freeze would be advisory rather than binding.

### B5 — While frozen, no authority-signed instruction changes vault or stream state

> If `vault.frozen`, every handler whose signer is `vault.authority` fails with
> `VaultFrozen`.

**Where.** This is deliberately *total*, so that it can be checked by inspection
rather than by reasoning about each handler's side effects. The authority-signed
handlers and their guards, all `require!(!vault.frozen, VaultFrozen)`:

| Handler | Freeze-guarded |
|---|---|
| `update_policy` | yes |
| `set_guardian` | yes |
| `nominate_authority` | yes |
| `accept_authority` | yes |
| `set_vault_paused` | yes |
| `withdraw_unallocated` | yes (via `accepts_discretionary_outflow`) |
| `add_recipient` | yes |
| `remove_recipient` | yes — *even though de-listing cannot move a token* |
| `create_stream` | yes (via `accepts_commitments`) |
| `cancel_stream` | yes |

`remove_recipient` is the interesting row. Exempting it would be defensible on
its own merits and would make the rule *smaller to justify but harder to audit*.
Totality was chosen over minimalism: "while frozen, the authority changes
nothing" is a sentence an auditor can verify by grep, and a rule with one
exception is a rule with one place to hide a mistake.

**Deliberate exemptions**, each of which is a *completion of an existing
obligation to a recipient* rather than a new decision by the authority:

| Handler | Signer | Why it is exempt |
|---|---|---|
| `activate_stream` | anyone | Moves no funds; flips a status byte. See B7. |
| `withdraw_stream` | the recipient | Pays money the vault already owes. Blocks the vault, not the victim. |
| `transfer_stream` | the recipient | The recipient redirecting their own claim. |
| `close_stream` | anyone | Reclaims rent on an already-settled stream; moves no tokens. |
| `fund_vault` | anyone | Moves tokens *in*. |
| `guardian_set_frozen` | the guardian | The brake itself. |

### B6 — Recipients' vested funds are reachable regardless of operator state

> `WithdrawStream` consults no protocol flag, no vault flag and no authority.

**Where.** The accounts struct (`instructions/stream.rs`) contains no `config`
account, and reads neither `vault.paused` nor `vault.frozen`. This is a
*structural* property, not a check that could be forgotten: there is no account
present from which to read the flag.

### B7 — A `Pending` stream cannot be permanently stranded

> Once `executable_at` has passed, `activate_stream` succeeds for any signer,
> whatever the protocol and vault flags say.

**Where.** `activate_stream` carries no `config` account and asserts only
`is_pending()` and `now >= executable_at`.

**Why this is an invariant and not an oversight.** An earlier revision gated
activation on `accepts_commitments`. That version had a failure mode: with the
guardian key lost while frozen — the accepted risk in `docs/THREAT_MODEL.md` — an
`Active` stream still pays its recipient, because `WithdrawStream` (B6) consults
nothing, while a `Pending` stream would be stranded forever, because activation
is the only door to withdrawal. Money that survives one flavour of freeze and
dies under another is a bug. The full argument is in the handler comment.

### B8 — Authority rotation cannot orphan anything

> The vault PDA is seeded on `creator` and `mint`, never on `authority`.

**Where.** Every vault lookup uses `seeds = [VAULT_SEED, creator.key(), mint.key()]`.
`creator` is written once at `create_vault` (to the creating payer) and never
written again; no instruction accepts it as a parameter. `accept_authority`
changes `vault.authority` only.

**What this prevents.** If the vault were seeded on `authority`, a handover
would relocate the vault to a different address, orphaning its token account
(`[VAULT_TOKENS_SEED, vault]`) and every live stream (`[STREAM_SEED, vault, n]`).
The correct guard is not a `constraint` check — the PDA derivation *is* the
constraint, since a wrong `creator` derives a different address and fails to
match the account. The regression test
"authority rotation leaves every PDA address unchanged" in `tests/bulkhead.test.ts`
holds this down.

---

## C. Schedule and arithmetic

### C1 — `start_ts < end_ts`, permanently

**Where.** `create_stream` requires `end_ts > effective_start` *after* clamping
`effective_start = max(requested_start, executable_at)`. No instruction mutates
`start_ts` or `end_ts` afterwards. The order matters: clamping first and
validating second means a long timelock cannot push the start past the end and
produce a degenerate window. `vested_amount` treats `end <= start` as an *error*
rather than paying out — see `docs/VERIFICATION.md`.

### C2 — A stream can never be back-dated

> `start_ts >= executable_at = created_at + policy.timelock_seconds`.

**Where.** `math::clamp_start`. This is the reason the timelock exists: without
it, a compromised authority could create a stream whose entire accrual window is
already in the past and withdraw months of "already vested" salary in the
transaction that created it.

### C3 — `cliff_ts ∈ [start_ts, end_ts]`

**Where.** `create_stream` step 4. Measured against the **clamped** start, so a
cliff cannot be placed before the stream could legally begin earning.

### C4 — Vesting is monotone in time and bounded by the total

> For fixed parameters, `vested(now)` is non-decreasing in `now`, and
> `0 <= vested(now) <= total` for all `now`.

**Where.** `math::vested_amount` is a single floor-division of a `u128`
intermediate, with early returns at `now < cliff` (0) and `now >= end` (total).
Monotonicity and boundedness are asserted over generated inputs in stage 2 of
`scripts/verify-math.mjs`.

### C5 — Rounding never over-pays

> `vested_amount` floors, and never exceeds `total_amount` at any `now`.

**Where.** `(elapsed * total) / duration` in `u128`, then clamped. Dust accrues
to the vault, never to the recipient. At `now >= end_ts` the function returns
`total` exactly, so no tokens are stranded by rounding.

### C6 — A cancellation never freezes below what has already been paid

> `withdrawn <= frozen_vested` after `cancel_stream`.

**Where.** `vested = max(accrued, withdrawn)`. `Clock::unix_timestamp` is the
stake-weighted median of recent validator clocks and is *expected* to be
monotonic but not guaranteed to be; without the clamp, a backwards reading makes
`unvested = total - accrued` too large and drives `outstanding` negative. This
was found by differential testing, not by review — see `docs/VERIFICATION.md`.

---

## D. Protocol-level

### D1 — The protocol fee can never exceed 1.00%

**Where.** `MAX_FEE_BPS = 100` (`constants.rs`); `update_protocol_fee` rejects
anything above it. The ceiling is a compile-time constant, so raising it requires
a program upgrade, not an admin action.

### D2 — Stream indices are dense, monotonic, never reused

> `index == vault.stream_count` on creation; `stream_count` increments exactly
> once per successful creation.

**Where.** `create_stream` step 2. The derivation
`[STREAM_SEED, vault, index.to_le_bytes()]` is therefore collision-free: index
`n` is used exactly once, and closing the account does not free `n` for reuse
because `stream_count` never decreases. Without the density check an authority
could create a stream at index `2^63` and make `stream_count` misreport the
number of streams.

### D3 — Every PDA is validated against its canonical bump

**Where.** `seeds = [..], bump` on every account; no bump is stored in state (the
`Stream.bump` field that an earlier revision carried was removed precisely
because it was written once and never read — see `docs/VERIFICATION.md`). Anchor's
`bump` constraint re-derives with `find_program_address`, which selects the
highest bump, so a non-canonical derivation cannot be substituted.

### D4 — Mint decimals are bounded

**Where.** `MAX_MINT_DECIMALS = 9`, enforced wherever a mint enters a vault.
Bounds the magnitude of the `elapsed * total` intermediate.

### D5 — The allow-list gates both entry points to a stream

**Where.** `create_stream` step 8 and `transfer_stream`. Checking only creation
would leave `transfer_stream` as a trivial bypass. Note the deliberate asymmetry:
de-listing a recipient does **not** touch existing streams, because the list
gates *creation of new claims*, not the payment of ones already made.

### D6 — Token accounts cannot be substituted

**Where.** The vault's token account is a PDA owned by the vault; a recipient's
account must be owned by the signing recipient; a fee treasury account must be
owned by `config.fee_treasury`. All three are enforced with `token::authority`
and `token::mint` constraints rather than by trusting a passed-in key.

---

## Invariants that are *not* claimed

Honesty about the boundary is worth more than a longer list.

- **A compromised authority can still take the uncommitted balance.** It cannot
  reach committed funds (B1), but the free balance is the operator's money and
  `withdraw_unallocated` is how the operator gets it out. There is no
  timelock on that path — a timelock is a *candidate* for a future revision, not
  a current property.
- **A compromised authority can cancel cancellable streams**, which releases
  their unvested remainder to the free balance and therefore to theft. The
  recipient keeps everything already accrued (A3, C6). Marking a stream
  `cancellable = false` at creation removes this path entirely, and freezing the
  vault removes it for *all* streams at once (B5) — which is the correct
  incident response, and is why the guardian exists.
- **Losing the guardian key while frozen bricks every authority path
  permanently.** Accepted and documented in `docs/THREAT_MODEL.md`. Recipients
  are unaffected, by B6 and B7.
- **The protocol admin is a single key.** It can pause and set the fee. It cannot
  move vault funds. Intended deployment is a governance PDA.
