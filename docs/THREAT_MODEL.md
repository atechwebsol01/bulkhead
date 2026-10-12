# Threat model

Bulkhead exists to answer one question: **what happens when the key that spends a
treasury is stolen?** Everything else in the design follows from taking that
question seriously.

The organising assumption is that the `authority` key **will** be compromised. It
is the key that runs payroll and treasury operations, so it is the key that lives
in an operational environment — a bot, a server, a delegate, a hot wallet. The
design therefore does not try to keep that key safe. It bounds what the key can do
when it is not.

---

## 1. Assets

| # | Asset | Whose | Loss means |
|---|---|---|---|
| A1 | Vault token account balance | the treasury owner | direct theft |
| A2 | `outstanding` — funds committed to live streams | the recipients | a promise broken |
| A3 | Vested-but-unwithdrawn funds | individual recipients | wages not paid |
| A4 | Vault address stability | the treasury owner | orphaned token account and streams |
| A5 | Availability of the vault | the treasury owner | funds inaccessible |
| A6 | Protocol fee revenue | the protocol | small revenue loss |

A2 and A3 are the assets the program exists to protect, and the distinction
between them matters: A1 belongs to the operator and is *supposed* to be
withdrawable; A2/A3 belong to recipients and are not. Most of this document is
about keeping those two apart under a compromised A1 key.

---

## 2. Actors and their capabilities

| Actor | Keys held | Assumed | Can | Cannot |
|---|---|---|---|---|
| **Authority** | vault `authority` | **hostile** | create/cancel streams, edit policy, rotate guardian, withdraw free balance, nominate a successor | pay an arbitrary address, touch `outstanding`, lift a freeze |
| **Recipient** | their own wallet | untrusted | withdraw their own claim, transfer their stream | withdraw more than vested, touch another stream, redirect a payout |
| **Guardian** | `vault.guardian` | honest, durable | freeze, unfreeze | move any token |
| **Protocol admin** | `config.admin` | semi-trusted | pause, set the fee (≤ 1%), set the fee treasury, nominate a successor | touch any vault's funds, block a withdrawal |
| **Third party** | none | untrusted | activate a stream, close a settled stream, fund a vault | change any outcome — all three are no-ops or gifts |

The authority is listed as **hostile** rather than as trusted-and-may-fail,
because a threat model that assumes compromise produces a different design from
one that assumes accidents. Accidents are a subset.

---

## 3. Trust boundaries

```
        ┌──────────────────────────────────────────────────────┐
        │  off-chain: frontend, RPC, operator tooling          │  ← untrusted
        │  (can lie about state; cannot authorise anything)    │
        └───────────────────────┬──────────────────────────────┘
                                │ signed transactions only
        ┌───────────────────────▼──────────────────────────────┐
        │  BULKHEAD PROGRAM  — the only authority that matters  │
        └───────┬───────────────────────────┬──────────────────┘
                │ CPI (SPL Token, fixed id) │
        ┌───────▼───────┐          ┌────────▼────────┐
        │  vault token  │          │ recipient token │
        │  account      │          │ account         │
        └───────────────┘          └─────────────────┘
```

Three boundaries are load-bearing:

1. **Off-chain → on-chain.** The frontend and RPC are untrusted by construction. A
   compromised frontend can misdescribe a transaction, but the wallet still signs
   an instruction the program validates. This protects the *funds*, not the
   *user's understanding* of what they signed — see R7.
2. **Authority → funds.** The whole point. Enforced by the account graph: there is
   no instruction that moves committed tokens to a destination the caller chooses.
3. **Guardian → authority.** One-directional and deliberate. The guardian can stop
   the authority; the authority cannot stop the guardian (while frozen), and cannot
   rotate the guardian while frozen.

---

## 4. Threats

Severity is the residual, after mitigation. "Quantified" means the loss is
bounded by a named thing rather than being open-ended.

### T1 — Compromised authority drains the vault · **HIGH, quantified**

**Mitigation.** `outstanding` is unreachable: `withdraw_unallocated` can only move
`amount - outstanding`, and that destination must be a token account the authority
already controls, so it cannot even be redirected to a third party. The recipient's
claim is protected by `WithdrawStream` requiring the *recipient* to sign.

**Residual.** The attacker gets the free balance — the operator's own money, which
`withdraw_unallocated` exists to release. That path has no timelock. It can also
`cancel_stream` on any **cancellable** stream, which releases the unvested
remainder to free balance and therefore to theft; the recipient keeps everything
already accrued.

**Bounded by.** `cancellable = false` removes the cancellation path per stream.
Setting the vault's policy caps bounds the value of a *new* stream the authority
can create for itself. A guardian freeze removes both paths for all streams at
once — which is the intended incident response.

**Accepted.** A timelock on `withdraw_unallocated` would materially reduce this
residual and is the single highest-value change to this design. It is proposed in
`docs/ROADMAP.md` and deliberately not implemented here, because adding a timelock
to the operator's own exit path has its own failure mode (an authority that cannot
recover funds during an incident) and deserves its own design pass and tests
rather than a late addition.

### T2 — Compromised authority redirects a payout to itself · **PREVENTED**

`withdraw_stream` requires the recipient's signature, requires the destination be
owned by that recipient (`token::authority = recipient`), and requires
`stream.recipient == recipient.key()`. The authority never signs this instruction.

### T3 — Compromised authority back-dates a stream and withdraws at once · **PREVENTED**

`clamp_start` forces `start_ts >= executable_at = created_at +
policy.timelock_seconds` on every creation path. There is no instruction that
mutates a schedule. The timelock is *not* what prevents back-dating — the clamp
is; the timelock exists to prevent create-and-grab-at-once, which the clamp alone
would not.

### T4 — Compromised authority pays itself through a new stream · **MEDIUM, policy-dependent**

If the policy does not require an allow-list, the authority can create a stream
whose recipient is itself. This is not a bug — it is what a permissive policy
means — but it is a real theft path that the *design* mitigates rather than the
*code*.

**Bounded by.** `per_stream_cap`, `total_commitment_cap`, `per_epoch_cap`,
`require_allowlist`, and the timelock. With caps configured, the loss per unit time
is bounded; with an allow-list, the path closes entirely.

### T5 — Compromised authority rotates the authority key · **HIGH, contained**

`nominate_authority` + `accept_authority` let the attacker complete a takeover.

**Residual.** The attacker owns the authority role. It does **not** get any new
capability: every constraint in T1–T4 still binds the new key, because the
constraints are properties of the vault, not of the key.

**Bounded by.** Intended deployment is a Squads v4 vault PDA as `authority`, so
"compromise the authority" means "compromise the multisig", which is a different
problem with well-understood answers. Do not reimplement threshold signatures.

### T6 — Freeze-then-rotate-the-guardian · **PREVENTED**

`set_guardian` requires `!vault.frozen`, so the sequence *freeze → rotate guardian
to attacker → unfreeze* fails at the second step. Without this guard a freeze would
be advisory.

### T7 — Pre-emptive guardian rotation, before anyone freezes · **MEDIUM, residual**

The authority can rotate the guardian at any time while the vault is unfrozen. An
authority that anticipates being frozen can therefore neuter the brake before
anyone can use it, and the brake is only useful against an authority that has not
yet noticed a monitor.

**Why it is not fixed here.** The obvious fix — require the *guardian* to sign its
own replacement — trades this residual for a different one: a lost guardian key
would become unrepairable, and the vault would have no working brake at all. Both
designs have a failure mode; this one keeps the brake repairable and relies on the
guardian being a durable object (a Squads multisig) that an operator key cannot
impersonate, plus monitoring that freezes on suspicion rather than on proof.

**Bounded by.** Operate the authority behind a multisig with a timelock, so
rotation is slow and visible. Proposed hardening in `docs/ROADMAP.md`: an
authority-signed rotation that a live guardian can veto.

### T8 — Recipient over-withdraws · **PREVENTED**

`claimable = vested.saturating_sub(withdrawn)` and `vested` is bounded by the
stream's lifetime payout, so `withdrawn` cannot exceed it. A recipient cannot
touch another stream: the accounts are `has_one = vault` and constrained by their
own PDA seeds.

### T9 — Third party activates or closes a stream · **HARMLESS BY CONSTRUCTION**

Both are permissionless on purpose. Activation moves no funds and is gated on the
clock, so calling it early fails and calling it late does nothing a recipient could
not have done. `close_stream` requires the stream to be settled and sends rent to
the vault's **creator**, not to the caller — a third party gains nothing and
cannot encode a destination.

### T10 — Arithmetic overflow or rounding theft · **PREVENTED**

All intermediates are `u128` or `checked_*`; rounding floors, so dust favours the
vault; `overflow-checks = true` in the release profile means a missed `checked_`
is a panic, not a wraparound. Bounds (`MAX_MINT_DECIMALS = 9`,
`MAX_STREAM_DURATION` = 10 years) keep the intermediates far from the `u128` edge.
Property-tested in `scripts/verify-math.mjs`.

### T11 — Malicious protocol admin · **LOW, contained**

The admin can pause, set the fee, and move the fee treasury. It cannot touch a
vault's funds and cannot block a recipient's withdrawal, because `WithdrawStream`
consults no protocol state.

**Residual.** An indefinite pause blocks new streams and the authority's
discretionary outflow. Availability, not custody.

### T12 — Compromised guardian key · **MEDIUM, availability only**

The guardian can freeze at will, which — combined with T13 — is a denial of service
on all authority actions. It cannot move a token.

**Bounded by.** Treating the guardian as a durable multisig, and the fact that a
worse outcome than "the operator cannot act" is not available to an attacker
holding only this key.

### T13 — Lost guardian key while frozen · **ACCEPTED RISK, availability only**

The one failure mode this design knowingly accepts. If the guardian key is lost
while `frozen` is set, no authority-signed instruction can ever succeed again:
`set_guardian` requires `!frozen`, so the guardian cannot be replaced, and the
freeze cannot be lifted.

**What still works.** Recipients. `WithdrawStream` and `activate_stream` consult no
vault flag (invariants B6/B7 in `docs/INVARIANTS.md`), so every recipient can still
take everything vested. Live streams continue to vest and can be claimed. A
renounced authority is simply unreachable.

**Why not fixed.** The dual-signature guardian rotation (authority **and** guardian
must both sign a rotation while frozen) would remove this. It is deliberately not
implemented: it is a new signing flow, it would invalidate the existing test
suite, and the honest version of this decision is that a pre-release program
should not add a second emergency mechanism on the strength of reasoning alone.
Documented in `docs/ROADMAP.md` with the exact shape of the change.

**Bounded by.** Guardian = Squads multisig; freeze authority not held by a single
hot key; the guard being *worth* more than the availability it costs.

### T14 — Off-chain compromise · **LOW, cannot move funds**

A compromised frontend or RPC can misrepresent policy, vesting, or the effect of a
transaction. Every on-chain constraint still binds, and the user's wallet still
signs.

**Residual, stated because it is the one people forget.** The user may be deceived
about what they are signing. The mitigation is client-side instruction decoding,
not a program change. Not implemented.

### T15 — Reentrancy or arbitrary CPI · **PREVENTED**

The program performs exactly one class of CPI: `TransferChecked` against a
`Interface<'_, TokenInterface>` whose program id is a fixed constraint, never
caller-supplied. There is no other CPI, no `invoke` of a user-provided program, and
no account the caller can substitute to gain control flow. Any future
transfer-hook-bearing mint would change this; see L4.

### T16 — Account substitution, missing signer, wrong PDA · **PREVENTED**

No instruction trusts a passed-in key without a constraint. PDAs are validated by
`seeds` + `bump` (canonical, never stored — invariant D3); the authority by
`has_one`; recipients by `has_one` on the stream *and* `token::authority` on their
token account.

### T17 — Unsolicited deposits corrupt accounting · **BY DESIGN**

Free balance is derived (`amount - outstanding`), never stored, so a direct
transfer is not an accounting event at all — it becomes spendable, which is the
documented behaviour rather than a rounding hole an attacker can farm. See
invariant A4 for why deriving beats caching.

### T18 — Validator-level clock skew · **LOW**

`Clock::unix_timestamp` is a stake-weighted median and can be biased within bounds.
The consequence is vesting *timing* skew, not theft: skewing the clock forward
accelerates the recipient's claim, never the authority's, and the authority's exit
path (`withdraw_unallocated`) does not consult the clock at all. The dangerous
case is a backwards reading, which is why `cancel_stream` clamps — see
`docs/VERIFICATION.md` §3.1.

---

## 5. Limitations accepted in this revision

| # | Limitation | Impact | Mitigation / plan |
|---|---|---|---|
| L1 | Lost guardian key while frozen bricks authority actions | availability only; recipients unaffected | T13; guardian as multisig; documented runbook |
| L2 | `withdraw_unallocated` has no timelock | free balance can be withdrawn instantly by a compromised authority | T1; proposed in `ROADMAP.md` |
| L3 | Pre-emptive guardian rotation (T7) | the brake can be neutered before use | authority behind a multisig; proposed veto in `ROADMAP.md` |
| L4 | Mint extensions are not inspected | a **transfer-fee** mint makes the recipient receive less than the accounted amount, with the fee borne by the recipient; a **transfer-hook** mint runs third-party code during every payout and can cause payouts to fail | see below |
| L5 | Observe-then-withdraw trust in the recipient's claim | none material | every claim is recomputable on-chain from immutable schedule fields |

**L4 deserves its own paragraph,** because it is the limitation most likely to be
mistaken for a non-issue, and because the program is *asymmetric* about it in a way
that needs stating explicitly.

**Inbound is handled.** `fund_vault` credits the **measured balance delta**, not
the requested amount, and calls `reload()` after the CPI before reading it — Anchor
does not refresh account data after a CPI, so without that the delta would always
read zero. It then enforces a caller-supplied `min_received`, so a funder can bound
the fee they are willing to absorb. A transfer-fee mint therefore cannot inflate
`total_deposited`, and `SlippageExceeded` exists precisely for this.

**Outbound is not.** `withdraw_stream` moves the *stated* amount with
`TransferChecked`, and for a mint carrying `TransferFeeConfig` the recipient is
credited less while the program decrements `outstanding` by the nominal amount. The
vault's books stay correct and the recipient silently receives less: the fee is
borne by the recipient, and the frontend will display a number they do not get.
A `TransferHook` mint is worse — it executes a third party's program on every payout,
breaks the "the program performs exactly one class of CPI" property in T15, and can
revert the payout outright.

The intended use is mints without those extensions, and the program deliberately
does not enable the metadata/extension-parsing features that would detect them
(`docs/DEPENDENCY_PINS.md` records that decision). The correct fix is a
`create_vault`-time rejection of mints whose extension data contains
`TransferFeeConfig` or `TransferHook`, and it is a pre-mainnet requirement in
`ROADMAP.md`. **It is stated here rather than quietly omitted because an audit
that has to discover its own scope is worth less than one that was told.**

---

## 6. Explicit non-goals

- **Threshold signatures.** The authority is designed to *be* a Squads v4 vault
  PDA. Reimplementing multisig is how you get a second, worse multisig.
- **Privacy.** Amounts and recipients are public, as on every other Solana
  program. Confidential-transfer is not used.
- **Sanctions or compliance screening.** No allow/deny list beyond the operator's
  own recipient allow-list.
- **Cross-chain.** No bridge, no remote state.
- **MEV resistance.** Stream creation, activation and closure are not
  MEV-sensitive: the amounts are fixed by the schedule, and a third party can only
  perform actions that are already authorised.
- **Key management.** The program cannot protect a private key from its owner. It
  is designed so that it does not have to.
