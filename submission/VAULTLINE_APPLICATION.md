# Vaultline Security Audit Grant — application

**How to use this file.** It is written as copy-paste answers to the six required
fields on the listing. Everything in `⟨angle brackets⟩` is a placeholder that must
be replaced before sending; §0 lists them in one place so none is missed. Nothing
else in this file needs editing.

---

## §0 Placeholders to fill before submitting

| Placeholder | What to put there | Why it matters |
|---|---|---|
| `⟨REPO URL⟩` | the public GitHub URL of the Bulkhead repository | the listing requires it, and the reviewer will open it |
| `⟨COLOSSEUM URL⟩` | the public Colosseum submission link | required by field 1 |
| `⟨TEAM NAME⟩` | the team or founder name | field 6 |
| `⟨NAME, ROLE⟩` ×N | each teammate and role | field 6 |
| `⟨EMAIL⟩` | a monitored email | the grant is awarded by email; an unmonitored one loses it |
| `⟨TELEGRAM / X handles⟩` | at least one reachable channel | Vaultline's own contact route is Telegram |
| `⟨GITHUB HANDLE⟩` | the org/user that owns the repo | reviewers check activity |
| `⟨CITY, COUNTRY⟩` | team location | Colosseum Tier 3 asks; Vaultline is a Dutch entity |

**Also required and currently outstanding:** the repository must be pushed and
public. `docs/PRIOR_WORK_DISCLOSURE.md` §5 states it plainly — *"Contact details in
the submission are placeholders and must be filled in before the application is
sent"* — and the same applies to the repo being published. Do not send this until
`git push` has happened and the README renders correctly on GitHub.

---

## §1 Field 1 — Project name, short description, Colosseum submission link

**Project name**

> **Bulkhead**

**Short description (one sentence, the version to use in any form field with a
character limit)**

> Bulkhead is a Solana treasury vault that separates custody from spending
> authority: a compromised operator key can grief, but cannot steal.

**Short description (the full field answer, ~120 words)**

> Bulkhead is a program-owned treasury vault for Solana teams, with a spending
> firewall between the key that operates the treasury and the money itself. Tokens
> sit in a program vault; the operator can only create streams bounded by a policy
> committed in advance — per-stream and total-commitment caps, an optional recipient
> allow-list, epoch spending windows, and a timelock before any stream can begin
> earning. If the operator's key is compromised, the attacker inherits a vault that
> will not let them take anything immediately, and a guardian key that can only ever
> stop things can freeze it. Recipients can always withdraw what they have already
> earned, including while the vault is frozen. A compromised authority can grief,
> but cannot steal.

**Colosseum submission link**

> `⟨COLOSSEUM URL⟩`

**One line on what makes it different,** if the form has room: the *mechanics* are
not novel — streaming and vesting are solved problems on Solana. The contribution is
the inverted trust assumption: existing products protect a recipient from
non-payment; Bulkhead protects a treasury *and* its recipients from the treasury's
own operator.

---

## §2 Field 2 — Repository link, and the specific programs to audit

**Repository**

> `⟨REPO URL⟩`

**Programs to audit**

> One program, and only one — the entire audit surface is:
>
> **`programs/bulkhead`** — program id `A5AmddxUojiTuVVnCQxyQAqwHFt3NtnaFkYaVUZ71op1`
> *(not yet deployed to any cluster)*
>
> It is a single Anchor program: **23 instructions, 20 accounts contexts, 37 error
> variants, 1,841 lines of code across 10 files.** There is no second program, no
> on-chain CPI surface exposed to third parties, no proxy, and no off-chain
> component that holds keys. The only external calls are `TransferChecked` against
> SPL Token / Token-2022, with the token program id fixed by account constraint
> rather than supplied by the caller.
>
> The front end (`app/`), the integration test suite (`tests/`), and the build
> tooling (`scripts/`) are **out of audit scope** and are described separately in
> `docs/AUDIT_SCOPE.md` §3.

**Per-file breakdown (in scope)**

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

---

## §3 Field 3 — Approximate lines of code

**Required field.**

> **Approximately 1,841 lines of code — 2,812 lines total — across 10 files, all in
> the single program `programs/bulkhead`.**

"Code" excludes blank lines and comment-only lines; the repository's own counter
produces both figures so the difference is not hidden:

```bash
node scripts/loc.mjs
```

The total for the repository (program + tests + tooling + front end) is 9,876 code
lines, and quoting that number as the audit figure would overstate the review by
roughly 5×, so it is not the number given here. The reasoning behind the count, the
methodology, and a frank comparison with the project's own earlier 1,200-line
estimate are in `docs/LINES_OF_CODE.md`.

**Also worth knowing before scoping:** 971 of the 2,812 lines are blank and a large
share of the remainder are comments. This is deliberate — the program's central
guarantees are claims about *what a reviewer can check by inspection*, so the freeze
rule is written as a table at the top of the handler that enforces it. 1,841 lines
is a size at which a full review is achievable rather than sampled, which is one of
the reasons this program is a good audit candidate.

---

## §4 Field 4 — Current stage, users, and TVL

**Stage: pre-devnet.**

> **There is no deployment.** The program has not been deployed to devnet, testnet
> or mainnet. It has **0 users, 0 TVL, and has collected 0 protocol fees.** No
> public cluster hosts it, so there is nothing to point at an explorer.
>
> What *is* done: the program is complete — all 23 instructions implemented — and
> type-checks, lints clean at `-D warnings`, and passes its host unit tests against
> the exact pinned toolchain (Anchor 0.31.1, Solana crates 2.1.21, Rust 1.84.0).
> What is *not* done is stated in the same document rather than in a footnote — see
> below.

**Stating the gaps, because a security reviewer will find them anyway**

`docs/VERIFICATION.md` opens with "read 'Not verified locally' before believing
anything above it", and its §6 is a table of what has **not** been executed:

- the 1,540-line bankrun integration suite has **never been run**, because the
  Anchor CLI is not installed on the development machine and no `.so` exists;
- consequently the behavioural coverage of `instructions/` and `state.rs` — 1,190
  of the 1,841 lines — is currently **zero**;
- `cargo build-sbf` has not been executed locally, so the SBF build path is
  unexercised.

What *has* been executed, green: the 16 Rust host unit tests (plus Anchor's
generated `test_id`), `cargo clippy --all-targets -- -D warnings`, `cargo fmt
--check`, and an independent JavaScript reimplementation of the vesting arithmetic
running 22 differential and property checks across 3 stages including 2,000
generated vault lifetimes. CI runs the missing steps on Ubuntu.

This is stated up front because the honest answer to "stage" is not "devnet" and
dressing up a pre-deployment program as a devnet one would be the first thing an
auditor checks.

---

## §5 Field 5 — Why an audit matters now (1–2 paragraphs)

> Bulkhead is a program whose entire value proposition is a security property, and
> that property is currently a claim rather than a proof. The claim is narrow and
> specific — *a compromised operator key can grief, but cannot steal* — and it is
> decomposable into a list of individually falsifiable invariants
> (`docs/INVARIANTS.md`), four containment guarantees (`docs/AUDIT_SCOPE.md` §4),
> and eighteen threats with residual severities (`docs/THREAT_MODEL.md`). A list
> that precise is a list that can be attacked line by line, which is exactly what an
> adversarial review does and exactly what the author of a threat model cannot do
> for himself. The program is about to hold other people's money and pay people
> their wages; the failure mode is not an inconvenience, it is contributors not
> being paid. It is also 1,841 lines, which means a review can be exhaustive rather
> than sampled — the rare case where an audit is genuinely conclusive rather than a
> best-effort sample.
>
> The timing argument is the one that actually matters. The program is **pre-devnet
> and pre-user**, so every finding is cheap: there is no migration to write, no
> deployed program to upgrade, no funds at risk during a fix, and no reputational
> cost to a correction. That window closes the moment it is deployed. There is also
> no security budget behind this project — it is an unfunded pre-deployment program,
> which is precisely the profile that ships unaudited and inherits the bugs a review
> would have found, and precisely who this grant exists for. Concretely, we know
> where we are least confident and have written it down rather than waited for it to
> be discovered: the totality of the freeze rule and whether one instruction is
> correctly exempted from it; the cancellation accounting, where differential
> testing already found one defect that review did not; and the Token-2022
> boundary, where we suspect the largest unaddressed risk in the program — the
> program does not inspect mint extensions, so a transfer-fee mint would silently
> shortchange recipients on payout. That last one is a design decision we are not
> certain is the right one, and we would rather have it argued with than agreed
> with.

**Supporting evidence for the three selection criteria, mapped to where it lives**

| Criterion | What supports it | Where |
|---|---|---|
| **Project potential** | A treasury vault whose differentiator is a threat model rather than a feature; rent costs of ~0.002 SOL per stream against a 1%-capped fee, so marginal economics are trivial and the real constraint is trust — which an audit is what buys. Honest competitive analysis, including where the differentiation is thin. | `docs/ECONOMICS.md`, `docs/COMPETITORS.md` |
| **Audit need** | Holds third-party funds; separates custody from authority; 18 threats with residuals; 6 pre-disclosed limitations; 6 specific questions we want argued rather than confirmed. | `docs/THREAT_MODEL.md`, `docs/AUDIT_SCOPE.md` §5, §8 |
| **Readiness** | Complete, buildable, lint-clean, unit-tested against exact pinned dependencies with the lockfile committed; one 1,841-line program, no off-chain key custody; the gaps in the *evidence* are documented as precisely as the code is. | `docs/VERIFICATION.md`, `docs/DEPENDENCY_PINS.md`, `docs/LINES_OF_CODE.md` |

---

## §6 Field 6 — Team and contact details

> **Team:** `⟨TEAM NAME⟩`
>
> `⟨NAME⟩` — `⟨ROLE⟩` — `⟨GITHUB HANDLE⟩`
> `⟨NAME⟩` — `⟨ROLE⟩` — `⟨GITHUB HANDLE⟩`
>
> **Location:** `⟨CITY, COUNTRY⟩`
>
> **Contact (monitored daily):**
> - Email: `⟨EMAIL⟩`
> - Telegram: `⟨TELEGRAM⟩`
> - X: `⟨X HANDLE⟩`
> - GitHub: `⟨GITHUB HANDLE⟩`
>
> **Availability for the audit window:** available for kickoff calls and for
> question turnaround within one working day for the duration of the engagement,
> and able to ship fixes continuously rather than in one batch at the end, so a
> reviewer can re-test against a fixed commit as findings land.

**If the team is one person,** say so rather than implying a larger team. State
which credentials are verifiable (GitHub history, prior shipped work) and which are
not. Vaultline has no published founder identities, which cuts both ways: a
submission with real, linked identities is a differentiator, and one that implies a
team it does not have is a liability.

---

## §7 Scope, and money

The grant is **up to 4,000 USDC** of audit service, and the listing notes that a
quote above that becomes a discount with the team covering the overage.

> We believe a focused review of a single 1,841-line program fits within the
> 4,000 USDC grant, provided the scope is the program rather than the program plus
> the front end. If a full review of all 23 instructions and the state machine
> requires more than the grant covers, **we will cover the overage**, and we would
> rather a reviewer propose the scope they believe is right than trim it to fit a
> number.
>
> Suggested starting point, in priority order, taken from `docs/AUDIT_SCOPE.md` §5:
>
> 1. The freeze invariant's totality and its exemption list (invariant B5)
> 2. Cancellation accounting and the `outstanding` identity (invariants A2, C6)
> 3. The Token-2022 mint-extension boundary (limitation L4) — *recommend deciding
>    the design question, not just reviewing it*
> 4. Epoch-cap rollover logic
> 5. `withdraw_stream`'s completion transition
>
> Everything in the program is in scope; that list is only a statement of where we
> are least confident.

---

## §8 Appendix — what a reviewer will find in the repository

| Document | Contents |
|---|---|
| `README.md` | front door: the problem, the containment property, instruction and PDA tables, build and verify commands |
| `docs/AUDIT_SCOPE.md` | this engagement: exact artefact, per-file LOC, out-of-scope components, the four claims, where we would look first, six pre-disclosed limitations, six questions |
| `docs/INVARIANTS.md` | every guarantee as a numbered, falsifiable claim with a file citation, plus an explicit "invariants **not** claimed" section |
| `docs/THREAT_MODEL.md` | 18 threats with residual severities, 6 accepted limitations, 6 explicit non-goals |
| `docs/ARCHITECTURE.md` | account model with real field lists, PDA derivation, instruction surface with signer and freeze behaviour, rejected alternatives |
| `docs/VERIFICATION.md` | what was executed and what was not; 16 defects found during development and how each was found |
| `docs/DEPENDENCY_PINS.md` | the exact pins, the commands, and why pinning is a security property |
| `docs/ECONOMICS.md` | fee design and its trade-off, rent arithmetic, break-even, honest zero-revenue status |
| `docs/COMPETITORS.md` | the landscape, and where the differentiation is thin or absent |
| `docs/ROADMAP.md` | pre-deployment blockers, hardening, explicitly-not-planned |
| `docs/LINES_OF_CODE.md` | the LOC figure, its methodology, and the reproducible script |
| `docs/PRIOR_WORK_DISCLOSURE.md` | provenance: no fork, no prior submission, what is known art, and a name change explained |
| `docs/SECURITY.md` | disclosure policy and the current posture |
| `docs/DEMO_SCRIPT.md` | the ≤3-minute demo shot list, including an honest fallback if devnet deployment is not ready |
