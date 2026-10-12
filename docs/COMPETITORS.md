# Competitive landscape

Written to be read by someone who will check it. Where a fact needs verification
before publication it says so rather than asserting a number that might be stale.

## 1. The honest summary first

Bulkhead's **mechanics are not novel.** Streaming and vesting payments on Solana are
a solved category with well-funded, live products. If the pitch were "stream tokens
over time", this project would be an also-ran and a reviewer would be right to say
so. The differentiator is not the feature set — it is the **threat model**:

> Existing streaming products are designed for a treasury whose operator is
> trusted, and protect the *recipient* from non-payment. Bulkhead is designed for a
> treasury whose operator is assumed to be compromised, and protects the treasury
> *and* the recipients from that operator.

That is a narrower claim, a harder one to make, and the only one this project can
substantiate. Everything below is written against that framing.

## 2. Categories

| Category | Representatives | What they optimise for |
|---|---|---|
| **Token streaming / vesting** | Streamflow, Zebec, Jupiter Lock, Bonfida vesting | delivering a schedule to a recipient; token launches and contributor vesting |
| **Token locking** | Jupiter Lock, Streamflow locks | time-locked custody with a cliff, often for investor/team allocations |
| **Multisig and treasury ops** | Squads (v4 vaults, spending limits) | shared control of a treasury, approvals, policy |
| **Streaming on EVM** | Sablier, Superfluid, LlamaPay | category context; different execution model, different account model |
| **Payroll / contractor payout** | Request, Coinshift, Rise, and the off-chain SaaS layer | fiat-denominated payroll with crypto rails |

The two categories that actually overlap are the first and the third, and the
intersection is where Bulkhead sits: a *streaming* product with the *adversarial
posture* of a multisig.

## 3. Where the difference is real

**3.1 The trust assumption is inverted.** A streaming product that a team's ops lead
can use is a product whose ops lead's key can drain it — that is the normal
trade-off, and most products resolve it by pointing at a multisig and calling the
problem solved. A Squads vault genuinely solves *who can move funds*. It does not
solve *what a single compromised signer or a delegated operator can do between
approvals*, and it cannot express a scheduled commitment, which is why teams end up
running payroll from a hot key beside the multisig rather than through it.

**3.2 The blast radius is a stated, testable quantity.** Every competing product has
a threat model, but almost none publish a residual-risk register with severities
before an audit. "A compromised authority can grief but cannot steal, and here are
the six ways that is currently false" is a claim that can be checked line by line
(`docs/THREAT_MODEL.md`, `docs/INVARIANTS.md`).

**3.3 Auditability is treated as a feature, not an afterthought.** No stored PDA
bumps, so a whole bug class is unrepresentable. A deliberately *total* freeze
invariant, so it can be verified by grep rather than by reasoning about each
handler. An error enum trimmed from 42 variants to 37 because five could never be
raised. An independent reimplementation of the arithmetic in a different language.
These are small things individually and they compound into an artefact that is
cheap to review — which matters most for a project with no security budget, i.e.
this one.

**3.4 A single, funded, one-mint vault with a real policy layer.** Caps,
allow-list, timelock, epoch windows. A multisig expresses approval; a streaming
product expresses a schedule; almost nothing expresses *a budget with a schedule
attached*, which is what a treasury actually is.

## 4. Where the difference is thin, or absent

Stated because a pitch that only lists advantages is not a pitch, it is an advert.

- **No novel mechanism.** Nothing here cannot be built by someone else in a month.
  The moat is the audit, the documentation, and the credibility of the threat model
  — and none of those are moats in the patent sense.
- **Incumbent distribution and trust.** Streamflow and Squads are live, audited, and
  have users. A pre-devnet program has none of the three, and the switching cost of
  "move your payroll to an unaudited program" is not a feature difference. It is
  the whole problem.
- **The generous interpretation of Bulkhead's thesis is that operators are
  careless.** If most teams run payroll from a Squads vault with a good policy and a
  hardware-backed signer, then Bulkhead's marginal protection is small and its
  marginal complexity is not. The strongest counter-argument to this project is not
  a competitor; it is that the threat it defends against is one that most teams have
  already mitigated by process.
- **No fiat rail, no accounting export, no tax reporting.** A payroll product that
  cannot export a salary ledger for an accountant has a long tail of unglamorous
  work ahead of it, and that work is why the incumbents are where they are.
- **Streaming is a feature, not a business.** The honest read of this category is
  that standalone streaming is a feature that payments platforms absorbed, which is
  what happened to moving from "streaming product" to "payments infrastructure".
  Bulkhead is deliberately not chasing that.

## 5. Why this wins the argument it is actually in

The competition that matters for this application is not Streamflow. It is every
other project applying to an audit grant, and the criteria are *project potential*,
*audit need* and *readiness*. On that table:

- **Audit need** is unusually high and unusually specific: a program that holds
  third-party funds and deliberately separates custody from authority has a
  threat model worth attacking, and the parts we are least sure about are named in
  `docs/AUDIT_SCOPE.md` §5.
- **Readiness** is high for the code and low for the evidence, and we say which is
  which. The program type-checks, lints clean and passes its unit tests; its
  integration suite has never been run (`docs/VERIFICATION.md` §6). A project that
  reports the first and hides the second is a worse bet, not a better one.
- **Potential** is bounded honestly: a 1%-capped fee on a rent-cheap program with
  trivial marginal economics, in a category with live incumbents. The upside is not
  "this becomes the default payroll rail"; it is "this becomes the safe way to do
  something teams currently do unsafely".

## 6. If a reviewer says the idea is not differentiated enough

They may be right, and this is the response rather than a rebuttal: the product
claim is deliberately narrow. The goal is not to displace streaming products. It is
to be the vault that a treasury uses *precisely because* its operator key is the
riskiest thing in the system — and to have that property be checkable rather than
asserted. If a team's threat model is "our ops lead is trusted and our signer is a
hardware wallet", Bulkhead is not for them, and the roadmap does not try to change
their mind.
