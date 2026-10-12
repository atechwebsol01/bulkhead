# Architecture

## 1. What Bulkhead is

A Solana program that holds a treasury and pays it out on a schedule, with a
spending firewall between the key that *operates* the treasury and the money
itself.

The design is one idea applied consistently:

> **Custody is separated from spending authority, and every outflow has a
> destination the caller cannot choose.**

A treasury on Solana is usually either a hot key — one leak, total loss — or a
multisig, which is safe but cannot express "pay this contributor 500 USDC over
30 days". Bulkhead is the missing middle: tokens sit in a program-owned vault, the
authority can only create streams bounded by a pre-committed policy, and if the
authority key leaks the attacker inherits a vault that will not let them take
anything immediately.

The **containment property**, stated once so it can be quoted consistently:

> A compromised authority key can grief, but cannot steal. It cannot reach funds
> already committed to a live stream, it cannot redirect a payout to an address of
> its choosing, and it cannot lift a guardian freeze. Recipients can always
> withdraw what they have already earned — during a pause, during a freeze, and
> even if the authority is renounced.

`docs/INVARIANTS.md` states the pieces of this as individually falsifiable claims;
`docs/THREAT_MODEL.md` attacks them.

---

## 2. Components and trust boundaries

```
┌──────────────────────────────────────────────────────────────────────────┐
│  app/  — Next.js front end (TypeScript)                                  │
│    reads vault/stream state, computes vesting for display, builds txs     │
│    UNTRUSTED with respect to funds: it cannot authorise anything that the │
│    program does not independently validate                               │
└──────────────────────────────┬───────────────────────────────────────────┘
                               │  signed transactions
┌──────────────────────────────▼───────────────────────────────────────────┐
│  programs/bulkhead  — the on-chain program (this is the audit surface)   │
│    23 instructions · 20 accounts contexts · 37 error variants            │
└──────────────┬──────────────────────────────────┬────────────────────────┘
               │ CPI: SPL Token / Token-2022       │ owns
               │ (program id fixed by constraint)  │
┌──────────────▼──────────────┐      ┌────────────▼─────────────────────────┐
│  vault token account       │      │  recipient token accounts             │
│  PDA-owned by the vault    │      │  owned by recipients                  │
└────────────────────────────┘      └───────────────────────────────────────┘
```

There is no server, no indexer, no off-chain state that anything depends on. Every
claim the front end renders is recomputable from on-chain accounts, which is what
makes the trust boundary drawable at the program's edge.

---

## 3. Account model

Five account types. Every field below is the real field list.

### `ProtocolConfig` — PDA `[b"protocol"]`, singleton

| Field | Type | Purpose |
|---|---|---|
| `admin` | `Pubkey` | pause, fee, treasury, admin handover. Intended to be governance. |
| `pending_admin` | `Pubkey` | two-step handover; `Pubkey::default()` when none |
| `fee_treasury` | `Pubkey` | must own the accounts that receive fees |
| `fee_bps` | `u16` | ≤ `MAX_FEE_BPS` (100 = 1.00%) |
| `paused` | `bool` | blocks creation and discretionary outflow — **not** activation or withdrawal |
| `total_vaults` | `u64` | informational |

`derive(InitSpace)`.

### `VaultPolicy` — embedded in `Vault`, `Copy`

| Field | Type | Meaning |
|---|---|---|
| `max_stream_amount` | `u64` | per-stream cap; `0` = no cap from the vault |
| `max_total_commitment` | `u64` | cap on total live commitments; `0` = uncapped |
| `min_stream_duration` | `i64` | `0` = protocol minimum (60 s) |
| `max_stream_duration` | `i64` | `0` = protocol maximum (10 years) |
| `per_epoch_cap` | `u64` | cap on creation per epoch; `0` = uncapped |
| `epoch_seconds` | `i64` | required when `per_epoch_cap != 0`, bounded 60 s – 365 d |
| `timelock_seconds` | `i64` | delay from creation to earliest activation, ≤ 30 days |
| `require_allowlist` | `bool` | when true, streams only to allow-listed recipients |

The hard ceilings live in `constants.rs` and are compiled in, so a policy may only
ever *narrow* them. `validate()` runs on every path that writes a policy, which
means an unsatisfiable policy cannot be installed in the first place — a config
that can only fail at stream-creation time is a trap for its own operator.

### `Vault` — PDA `[b"vault", creator, mint]`, `derive(InitSpace)`

| Field | Type | Notes |
|---|---|---|
| `creator` | `Pubkey` | **immutable** PDA seed component; written once at creation |
| `authority` | `Pubkey` | spending authority; the key the threat model assumes is compromised |
| `pending_authority` | `Pubkey` | two-step handover |
| `guardian` | `Pubkey` | one-way brake: freeze, and lift its own freeze |
| `mint` | `Pubkey` | the only mint this vault holds |
| `token_account` | `Pubkey` | PDA `[b"vault_tokens", vault]` |
| `policy` | `VaultPolicy` | the firewall |
| `total_deposited` | `u64` | lifetime, informational |
| `total_streamed` | `u64` | lifetime paid to recipients, informational |
| `outstanding` | `u64` | Σ over live streams of `total_amount - withdrawn` |
| `stream_count` | `u64` | lifetime streams **and** the next expected index |
| `active_streams` | `u64` | streams currently `Active`, informational |
| `epoch_start` | `i64` | when the current epoch opened |
| `epoch_spent` | `u64` | committed during the current epoch |
| `paused` | `bool` | authority wind-down; blocks new commitments only |
| `frozen` | `bool` | guardian emergency stop |

`total_deposited`, `total_streamed` and `active_streams` are **write-only
telemetry**: they are never read by a guard, and they exist so that a client can
render a vault without an indexer. `outstanding` is not telemetry — invariant A2
explains why it is load-bearing, and invariant A4 explains why the free balance is
*not* stored alongside it.

### `Stream` — PDA `[b"stream", vault, index.to_le_bytes()]`

| Field | Type | Notes |
|---|---|---|
| `vault` | `Pubkey` | `has_one`-checked on every touch |
| `recipient` | `Pubkey` | the only key that may withdraw |
| `index` | `u64` | asserted equal to the instruction argument in every non-create handler |
| `total_amount` | `u64` | never changes |
| `withdrawn` | `u64` | monotonic |
| `frozen_vested` | `u64` | set only by cancellation; the lifetime payout once cancelled |
| `start_ts`, `cliff_ts`, `end_ts` | `i64` | immutable schedule |
| `cancelled_at` | `i64` | `0` when not cancelled |
| `executable_at` | `i64` | `created_at + policy.timelock_seconds` |
| `status` | `StreamStatus` | `Pending` / `Active` / `Cancelled` / `Completed` |
| `cancellable` | `bool` | immutable; `false` makes the stream uncancellable forever |

`Stream` does **not** derive `InitSpace` — it is a manual constant (`STREAM_SPACE`)
because it carries an enum. There is no stored bump (see below).

### `RecipientAllowance` — PDA `[b"allowance", vault, recipient]`

Two fields, `vault` and `recipient`. **Existence of the account is the
permission**, which is why `add_recipient` and `remove_recipient` take *no*
instruction arguments: the account *is* the intent, so an argument and an account
can never disagree. It also gets the replay protection for free — `init` fails on a
double-add rather than silently succeeding.

---

## 4. PDA derivation

| Account | Seeds | Signed by |
|---|---|---|
| `ProtocolConfig` | `["protocol"]` | — |
| `Vault` | `["vault", creator, mint]` | — |
| vault token account | `["vault_tokens", vault]` | the **vault**, when paying out |
| `Stream` | `["stream", vault, index_le]` | — |
| `RecipientAllowance` | `["allowance", vault, recipient]` | — |

Three properties are deliberate, and all three are enforced by derivation rather
than by a `constraint` check:

1. **No bump is stored anywhere.** Every lookup is `seeds = [..], bump`, which makes
   Anchor re-derive with `find_program_address` and therefore enforce the *canonical*
   bump. This removes the stale-or-non-canonical-stored-bump bug class by making it
   unrepresentable. (`Stream` *did* carry a bump field; it was written once and read
   never, and was removed — `docs/VERIFICATION.md` §3.4.)
2. **The vault is seeded on `creator`, never on `authority`.** Seeding on a mutable
   field means a handover relocates the vault, orphaning its token account and every
   live stream. A `constraint` cannot express this; the derivation does, because a
   wrong seed component simply derives a different address that does not match.
3. **`creator` is written once and never written again.** No instruction accepts it
   as a parameter, so the vault's address is genuinely stable for its lifetime.

---

## 5. The balance model

```
vault_token_account.amount   — the truth, owned by the program
Vault.outstanding            — Σ over live streams of (lifetime_payout − withdrawn)
available                    — amount − outstanding, DERIVED, never stored
```

Only one quantity is written down, and the derived one is derived *because* writing
it down is how treasuries drift. The lookup, `Vault::available_from`, returns
`InvariantViolated` if the subtraction would underflow rather than saturating —
because a saturating subtraction here would silently convert a bookkeeping bug into
free money.

`create_stream` is the only place `outstanding` grows, and it grows by exactly the
amount that was checked against `available`. `withdraw_stream` and `cancel_stream`
only shrink it. That is the whole of invariant A1, and it is checked over 2,000
generated vault lives in `scripts/verify-math.mjs`.

---

## 6. Instruction surface

23 instructions. "Authority-signed handlers" means the signer is `vault.authority`,
which is the set that invariant B5 requires to be freeze-guarded.

### Protocol (6)

| Instruction | Signer | Notes |
|---|---|---|
| `initialize_protocol` | payer | one-time; `fee_bps` capped at 1% |
| `update_protocol_fee` | admin | capped |
| `update_fee_treasury` | admin | |
| `pause_protocol` | admin | global kill switch |
| `nominate_admin` | admin | two-step handover |
| `accept_admin` | nominee | |

### Vault (11)

| Instruction | Signer | Frozen? | Notes |
|---|---|---|---|
| `create_vault` | creator | n/a | vault + its token account, one transaction |
| `update_policy` | authority | **blocked** | whole policy replaced; `validate()` runs |
| `set_guardian` | authority | **blocked** | rotation cannot happen mid-incident (T6) |
| `nominate_authority` | authority | **blocked** | |
| `accept_authority` | nominee | **blocked** | address-stable by derivation |
| `set_vault_paused` | authority | **blocked** | |
| `guardian_set_frozen` | **guardian** | — | the brake, in both directions |
| `fund_vault` | funder | allowed | money in; credits the measured delta with `min_received` slippage guard |
| `withdraw_unallocated` | authority | **blocked** | free balance only; destination must be an account the authority controls |
| `add_recipient` | authority | **blocked** | no instruction args; `init` is the replay guard |
| `remove_recipient` | authority | **blocked** | rent back to the authority; live streams unaffected |

### Stream (6)

| Instruction | Signer | Frozen? | Notes |
|---|---|---|---|
| `create_stream` | authority | **blocked** | the only writer of `outstanding` growth |
| `activate_stream` | **anyone** | allowed | clock-gated only; moves no funds |
| `withdraw_stream` | **recipient** | allowed | no `config` account exists to consult |
| `cancel_stream` | authority | **blocked** | vested stays claimable; unvested returns to free balance |
| `close_stream` | **anyone** | allowed | requires settlement; rent → vault `creator`, not the caller |
| `transfer_stream` | **recipient** | allowed | re-gated by the allow-list for the new recipient |

`close_stream` paying rent to the **creator** rather than the caller is what makes
it safely permissionless: there is no destination for a third party to encode.

---

## 7. Stream lifecycle

```
                  create_stream (timelock_seconds > 0)
                                 │
                                 ▼
                            ┌─────────┐
                            │ Pending │  vested_at() ≡ 0
                            └────┬────┘
      now >= executable_at,      │
      any signer                 │
                                 ▼
        create_stream with  ┌─────────┐        cancel_stream (authority, cancellable)
        timelock_seconds=0 →│ Active  │───────────────┬────────────────────────────┐
                            └────┬────┘               │                            │
        withdraw until          │                      ▼                            │
        withdrawn == total      │                 ┌────────────┐                    │
                                 ▼                 │ Cancelled  │                    │
                            ┌───────────┐          └─────┬──────┘                    │
                            │ Completed │                │  lifetime payout is      │
                            └───────────┘                │  frozen_vested, capped   │
                                                          │  below what was paid     │
                                                          ▼                          │
                                                    withdraw remaining ◄──────────────┘
```

Two asymmetries are intentional:

- `create_stream` with `timelock_seconds == 0` produces an `Active` stream directly.
  The timelock is a policy property, not a lifecycle stage — a treasury that wants
  instant streams sets the timelock to zero and accepts that its authority has no
  cooling-off window.
- Cancellation does not destroy the stream, it **freezes its lifetime payout** at
  today's vested amount. The recipient keeps claiming against the frozen figure and
  can still close the account afterwards. Cancellation stops the future, never the
  past.

`transfer_stream` works on `Pending` and `Active` alike; the recipient re-signs and
the new recipient is re-gated by the allow-list when the policy requires one.

---

## 8. Vesting arithmetic

```
cliff           now <  cliff_ts        → 0
ended           now >= end_ts          → total        (exact, so no dust is stranded)
degenerate      end_ts <= start_ts     → Err(InvalidSchedule)
elapsed <= 0                           → 0
otherwise       floor(total × elapsed / duration)     in u128
```

Properties, each an invariant with a test:

- Monotone non-decreasing in `now`, and bounded by `total` at every `now`.
- Floor rounding, always in the vault's favour: dust never becomes an overpayment.
- `u128` intermediates, so `total × elapsed` cannot overflow at the
  `MAX_MINT_DECIMALS = 9` / `MAX_STREAM_DURATION` bounds.
- A degenerate schedule **errors** rather than paying out. This was a fail-open
  branch that was unreachable by construction; it is now fail-closed, because the
  cost of fail-closed is zero and the cost of the branch becoming reachable is an
  entire stream paid in one instruction. (`docs/VERIFICATION.md` §3.3.)

`effective_start = max(requested_start, executable_at)`. That clamp is what makes
back-dating impossible — *not* the timelock. With `timelock_seconds = 0` the clamp
still pins `start_ts >= now`.

---

## 9. Token program support

Both classic SPL Token and Token-2022, through `anchor_spl::token_interface`, with
`anchor-spl`'s features narrowed to `["token", "token_2022"]`. Associated-token,
metadata, and the extension-parsing features are deliberately **off**: the program
never derives an ATA, never reads token metadata, and does not inspect mint
extensions — each of those is audit surface bought for nothing.

The consequences of not inspecting mint extensions are real and are written up as
limitation L4 in `docs/THREAT_MODEL.md`: a transfer-fee mint silently shortchanges
the *recipient* on payout, and a transfer-hook mint runs third-party code during a
payout. Inbound is handled (`fund_vault` credits the measured delta);
outbound is not, and a `create_vault`-time rejection is a pre-mainnet item.

---

## 10. Compute and denial of service

- **No instruction iterates over accounts.** Every handler touches O(1) accounts, so
  there is no unbounded loop to exhaust the compute budget with. The allow-list is
  an arbitrary-size map implemented as one PDA per recipient precisely so that
  lookup is O(1) rather than a scan.
- **Stream count is unbounded but self-limiting.** Each stream costs rent, paid by
  the authority, and indices are dense and monotonic (`index == stream_count`),
  which stops an authority from creating a stream at index 2⁶³ and making
  `stream_count` misreport reality.
- **Activation and closure are permissionless**, so a vault cannot be held hostage by
  the recipient's or authority's inaction.

---

## 11. Program identity and upgrade authority

| | |
|---|---|
| Program id | `A5AmddxUojiTuVVnCQxyQAqwHFt3NtnaFkYaVUZ71op1` |
| Status | **pre-devnet**: not deployed, no users, no TVL |
| Upgrade authority | a single key at present; intended to be a Squads v4 vault before mainnet |

`scripts/check-idl.mjs` enforces the program id in three places at once
(`declare_id!`, `Anchor.toml`, and the client) so that a partial edit cannot ship a
program whose IDL points somewhere else.

An upgrade authority is a trust assumption, and pretending otherwise is worse than
stating it: until the upgrade authority is a multisig with a timelock, an upgrade
can change anything this document promises. That is the first item in
`ROADMAP.md`'s pre-mainnet list.

---

## 12. Decisions, and the alternatives that were rejected

**A separate `creator` field instead of seeding on `authority`.** Rejected:
seeding on a mutable field makes the vault's address a function of who currently
controls it. Cost: one extra 32-byte field and one concept to explain.

**`RecipientAllowance` as a PDA per recipient instead of a `Vec<Pubkey>` in the
vault.** Rejected: a vector in the vault makes every stream creation O(n) and makes
the vault account grow without bound, and reallocation is an early Solana footgun.
Cost: one account per allow-list entry, and the allow-list size is no longer
inspectable from a single account.

**No stored bump.** Rejected the alternative of deriving once and caching, because
the failure mode of a stale cached bump is a fund-losing one and the cost of
re-deriving is a few hundred compute units.

**Separate `Accounts` structs for each stream instruction instead of one shared
struct.** Rejected after trying: a single struct cannot serve all six, because the
signer differs (`authority` vs `recipient` vs anyone) and the accounts differ
(`WithdrawStream` must *not* contain `config`). Sharing would have forced optional
accounts, which is exactly where "the constraint was accidentally skipped" bugs
live. Cost: six structs, twenty contexts total.

**Fail-closed on a degenerate schedule.** Described in §8; the alternative was to
leave a branch that pays out everything because it is unreachable, which is a
promise about the future rather than about the code.

**Deliberately not implemented: threshold signatures.** The authority is designed
to *be* a Squads v4 vault PDA. Building a second, worse multisig inside a payroll
program is how you acquire two problems.

**Deliberately not implemented: dual-signature guardian rotation while frozen.**
It would close residual T13, at the cost of a new signing flow and a new failure
mode, added on the strength of reasoning rather than testing. It is written up in
`ROADMAP.md` instead, with the exact shape of the change — an honest residual beats
a hasty mitigation.
