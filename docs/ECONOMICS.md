# Economics

Short, because the honest answer is simple, and a project that writes three pages
about revenue it does not have is telling you something.

## 1. Who pays, and for what

| Actor | Pays | Receives |
|---|---|---|
| Vault creator | rent (vault, token account, stream accounts, allowances), transaction fees | a treasury that a compromised operator key cannot drain |
| Vault creator | a **protocol fee** on each stream committed | — |
| Recipients | nothing | scheduled claim on a program-owned vault |
| Protocol | — | the fee, paid into `config.fee_treasury` |

The fee is charged **once, at `create_stream`**, from the vault's *free* balance —
never from committed funds, and never from a recipient's claim. It is computed in
`math::fee_amount` and rounds **down**, always in the payer's favour, so the
protocol can never take more than `fee_bps` of an amount.

The ceiling is `MAX_FEE_BPS = 100` (1.00%), a compile-time constant. Raising it
requires a program upgrade, which means it requires the upgrade authority — which is
the point. **A fee cap that governance can raise is not a cap**; it is a promise
about future governance, and this project would rather have the constraint in the
binary than in a charter.

## 2. The fee is charged on commitment, and that is a real trade-off

Charging at creation is simple, immediate, and predictable: the payer knows the fee
before signing, and the protocol has no per-withdrawal bookkeeping.

The cost is that the fee is levied on **notional**, not on what is delivered. Create
a 10,000 USDC twelve-month stream, cancel it after one month, and the protocol has
charged 1% of 10,000 while only ~833 USDC will ever move. The over-charge is real
and it is charged to the party who cancelled, which is also the party who chose to
cancel.

The alternative — charge on payout, 1% of each withdrawal — is fairer per unit of
value delivered and is materially more complex: it needs fee bookkeeping per stream,
it changes the `outstanding` arithmetic that every invariant in the document leans
on, and it makes the fee's cost to the recipient visible only retroactively. It also
has a worse failure mode for the protocol: a cancelled stream pays nothing, so
cancellation becomes a way to use the program for free.

For a treasury product, "a known cost at the moment of commitment" is the right
default and the cancellation case is bounded and disclosed. If the audit argues
otherwise it is a genuinely interesting finding, and it is listed as a question in
`docs/AUDIT_SCOPE.md` §8.

## 3. Cost structure

Solana rent is `(128 + size) × 6960` lamports. At the measured account sizes:

| Account | Size | Rent (SOL) | Who pays |
|---|---:|---:|---|
| `Stream` (`STREAM_SPACE = 146`) | 146 B | ~0.00191 | vault authority, at creation |
| `Vault` | ~315 B | ~0.00308 | creator, once |
| vault token account | 165 B | ~0.00204 | creator, once |
| `RecipientAllowance` | 72 B | ~0.00139 | authority, per allow-listed recipient |
| transaction | — | ~0.000005 | whoever signs |

Stream rent is the only recurring cost, and it is **returned** on `close_stream`,
which is permissionless precisely so that a vault cannot accumulate dead accounts
because the only person who cared stopped caring. Rent on a closed stream goes to
the vault's `creator`, not to the caller, so closure cannot be farmed.

Deployment is a one-time ~1.5 SOL (program account plus programdata, both
rent-exempt, for a program of this size), repeated in a smaller amount on each
upgrade.

## 4. Break-even

The marginal economics are unusually good, and the arithmetic is short enough to
state completely.

> A stream covers its own rent when `0.00191 / fee_rate <= notional`.
> At the maximum 1% fee, that is **notional >= 0.191 SOL.**

So any stream worth roughly 0.2 SOL or more is rent-positive at the protocol's
maximum fee. A stream of 1,000 SOL would generate ~10 SOL of protocol revenue
against ~0.002 SOL of cost, and would be profitable for the vault's operator too,
since the alternative for a treasury that size is a multisig, an off-chain
spreadsheet, and a person clicking through it every month.

Deployment break-even is likewise trivial: ~1.5 SOL of one-time cost is recovered
by ~150 SOL of lifetime streamed notional — for most teams, one month of payroll.

**The conclusion is that this is not a cost problem.** At any plausible SOL price,
the program's unit economics are dominated not by compute, rent or fees, but by
whether anyone wants to run payroll this way at all. That question is a
distribution and trust question, and no amount of protocol engineering answers it.

## 5. There is no token, and no plans for one

The fee is the entire revenue model. A fee-taking program whose fee is a compile-time
constant does not need a token, an emissions schedule, or a governance vote, and a
token attached to a program that takes 1% of payroll would be a governance
mechanism in search of a decision to make. `ROADMAP.md` §3 records this as an
explicit non-goal so that it does not have to be re-argued.

## 6. Current state, in numbers

| Metric | Value |
|---|---|
| Deployed on any cluster | **no** |
| Users | **0** |
| TVL | **0** |
| Lifetime protocol fees collected | **0** |
| Program lines of code | 1,841 |
| Third-party audit | **none** |

Every number a reader cares about is zero, and the last row is the reason this
application exists.
