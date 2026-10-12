# Pitch deck

12 slides, ~5 minutes spoken. Written as slide content plus the note that matters:
**what the slide is doing.** A deck whose slides restate each other is three slides
with twelve numbers.

Design rules applied throughout: one idea per slide, the claim and its evidence in
the same frame, and no number that is not in a repository document.

---

## Slide 1 — Title

> **Bulkhead**
> A Solana treasury vault a stolen key cannot drain.
>
> `⟨REPO URL⟩` · `⟨TEAM⟩` · `⟨CONTACT⟩`

**Doing what.** Naming the claim in ten words. If a reader stops here, the tagline
is the whole submission.

---

## Slide 2 — The problem, as a single screenshot

> A Solana explorer page. A team's treasury. A balance. **One signer.**

> "This is how most teams hold a treasury: one key, all of it. Everyone knows that's
> wrong. The usual fix is a multisig — which is safe, and which cannot express 'pay
> this contributor 500 USDC over the next 30 days'. So payroll runs from a hot key
> somewhere next to the multisig."

**Doing what.** Making the reader feel the gap. Not a diagram of the gap — the actual
account, with the single signer, because that is what makes it land.

---

## Slide 3 — The gap, named

| | Multisig | Streaming product | **Bulkhead** |
|---|---|---|---|
| Protects the treasury from a compromised signer | partly | **no** | **yes** |
| Expresses a scheduled commitment | no | yes | yes |
| Bounds what a *delegated operator* can do between approvals | no | no | yes |
| Survives a full operator-key compromise | — | no | yes |

**Doing what.** Positioning in one frame. Note that claim 1 for multisig says
*partly*: a Squads vault is genuinely good at *who can move funds*, and this deck does
not pretend otherwise — that honesty is what makes claims 3 and 4 credible.

---

## Slide 4 — The design

```
                 guardian  ──freeze──▶
                    ▲                │
                    │ cannot rotate  ▼
        authority ──▶ VAULT (program-owned) ──▶ streams ──▶ recipients
             │            │
             │            └── policy: caps · allow-list · timelock · epochs
             └── can create, cancel, and withdraw ONLY the free balance
```

**Doing what.** One picture that survives being screenshotted. The arrow directions
*are* the argument: `guardian → vault` is one-way, and `authority → vault` is
delimited by the policy box underneath.

---

## Slide 5 — The containment property

> ## A compromised authority can grief, but cannot steal.

Four numbered consequences, each with the mechanism in one clause:

1. Cannot reach funds committed to a live stream — `outstanding` is unreachable from
   any authority-signed instruction.
2. Cannot redirect a payout — the destination is constrained to an account owned by
   the recipient, who must sign.
3. Cannot lift a freeze — the freeze is guardian-signed only.
4. Cannot replace the guardian while frozen — `set_guardian` requires `!frozen`.

**Doing what.** This is the thesis slide. Every clause after the em-dash is the
*mechanism*, because "cannot steal" without a mechanism is marketing.

---

## Slide 6 — The part that makes it a firewall, not a lock

> **The vault is frozen. The recipient withdraws anyway. In the same frame.**

> "Here is what separates a firewall from a lock. In the frozen state I've just shown
> you, the operator cannot do anything at all. And the recipient claims what they've
> already earned — right now. The program has no account it could read to stop
> them."

**Doing what.** Pre-empting the obvious objection. A reviewer's first thought on
seeing a kill switch is *"so you can freeze my wages?"* — this slide answers it before
it is asked, which is worth more than any slide that adds a feature.

---

## Slide 7 — Numbers

| | |
|---|---|
| Program lines of code | **1,841** (2,812 total, 10 files) |
| Instructions | **23** |
| Error variants | **37** — every one reachable; 5 dead ones were removed |
| Accounts contexts | 20 |
| Deployed | **no — pre-devnet, 0 users, 0 TVL** |
| Third-party audit | **none** |
| Tests executed and green | 16 host unit tests, `clippy -D warnings`, `fmt`, and 22 checks in an independent JS arithmetic oracle |
| Tests written and **never executed** | the 1,540-line bankrun integration suite |

**Doing what.** Two jobs, and the second matters more. The first is scale. The second
is putting the unrun suite on the same slide as the green tests, because a judge who
audits the claim finds it true — and a judge who audits a claim and finds it
*rounded* starts doubting every other number.

---

## Slide 8 — Why an audit, now

> The value proposition **is** a security property. Today it is a claim.
>
> The program is pre-devnet: no migration, no deployed upgrade, no funds at risk
> during a fix, no reputational cost to a correction. **That window closes on
> deployment.**
>
> And there is no security budget behind this project — which is the profile that
> ships unaudited and inherits the bugs a review would have caught.

**Doing what.** Arguing timing rather than merit. Every unfunded pre-deployment
project can say "we need an audit"; the differentiating argument is that the cost of
a finding is at its minimum *right now* and rises monotonically from here.

---

## Slide 9 — Where we are least confident

> ### Written down before an auditor had to find it.
>
> 1. The freeze invariant's **totality**, and whether exempting `transfer_stream` is
>    correct.
> 2. **Cancellation accounting** — differential testing already found one defect
>    (a clock non-monotonicity) that review did not.
> 3. The **Token-2022 boundary**: mint extensions are not inspected, so a
>    transfer-fee mint silently shortchanges the recipient on payout. We think this
>    is the largest unaddressed risk in the program.
> 4. Epoch-cap rollover logic. 5. `withdraw_stream`'s completion transition.
>
> Plus **six limitations already conceded**, including a lost guardian key
> permanently disabling all authority actions, and no timelock on the operator's own
> exit path.

**Doing what.** Converting a weakness into the strongest slide in the deck. A team
that names its own worst risk is a team whose other claims are worth reading. This is
also the slide an auditor remembers, because it is the one that saves them a week.

---

## Slide 10 — Evidence, not adjectives

> Every guarantee is a numbered, falsifiable claim with a file citation —
> `docs/INVARIANTS.md`.
>
> Including an explicit **"invariants not claimed"** section, which is where most
> security documentation quietly omits things.
>
> `docs/VERIFICATION.md` opens with *"read 'Not verified locally' before believing
> anything above it."*

**Doing what.** Showing the artefacts are inspectable. Ten documents named in
`submission/VAULTLINE_APPLICATION.md` §8; the reader can check any of them in a
minute, which is the point.

---

## Slide 11 — Economics, without a story

| | |
|---|---|
| Revenue | 1% of committed notional, **capped in the binary** |
| Cost per stream | ~0.002 SOL rent, **returned on close** |
| A stream covers its own rent at | notional ≥ ~0.19 SOL |
| Deployment | ~1.5 SOL, one-time; recovered by ~150 SOL of lifetime notional |
| Token | none, and none planned |

> "This isn't a cost problem. At any plausible SOL price, whether this works is
> entirely a question of whether teams want to run payroll this way — which is a
> trust question, and trust is what an audit buys."

**Doing what.** Refusing to inflate. The honest read of these numbers is that the
business is trivially profitable at small scale and completely unproven on demand,
and a judge who has seen a hundred decks recognises which of those two facts is being
sold.

---

## Slide 12 — The ask, and the close

> **Vaultline Security Audit Grant** — up to 4,000 USDC.
>
> Scope: one program, 1,841 lines. We will cover any overage.
>
> ### A compromised authority can grief, but cannot steal.
> ### Six ways that is currently false are in the repository.
> ### `⟨REPO URL⟩`

**Doing what.** Ending on the same sentence the deck opened with, now backed by
eleven slides of evidence. The ask is specific and small, which is the appropriate
size for an ask.

---

## Appendix slides (only if asked)

- **A1 — Instruction surface.** The 23 instructions with signer and freeze-guard
  columns, from `docs/ARCHITECTURE.md` §6.
- **A2 — PDA derivations.** `docs/ARCHITECTURE.md` §4, including why the vault is
  seeded on `creator` and not on `authority`.
- **A3 — Threat table.** All 18 threats with residual severities, from
  `docs/THREAT_MODEL.md` §4.
- **A4 — Competitive landscape.** `docs/COMPETITORS.md` §4, *including* where the
  differentiation is thin or absent. Volunteering this is more persuasive than being
  asked for it.
- **A5 — Defects found during development.** All fifteen, with how each was found
  (review vs. fuzzing vs. compiler), from `docs/VERIFICATION.md` §3.
