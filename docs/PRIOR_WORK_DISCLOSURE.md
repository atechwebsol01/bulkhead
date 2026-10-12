# Prior work disclosure

Colosseum treats undisclosed prior work as a hard disqualifier, and "we didn't
think to mention it" is not a defence. This file is the complete inventory: what
existed before, what was written for this project, and what the contribution
actually is.

## 1. Provenance of the code

| Question | Answer |
|---|---|
| Is this a fork? | **No.** `programs/bulkhead`, `tests/`, `scripts/` and `app/` were written for this project. |
| Is any file copied from another Solana project? | **No.** No file is a copy or a modified copy of another repository's source. |
| Does it depend on third-party code? | **Yes, as normal dependencies** — `anchor-lang`, `anchor-spl`, the `solana-program` crate family, `spl-token-2022`. All public, all recorded with versions and rationale in `docs/DEPENDENCY_PINS.md`, and all built `--locked` against a committed lockfile that names an exact version for every crate in the graph. |
| Are there vendored or patched dependencies in the shipped tree? | **No.** A local stub of `solana-secp256r1-program` was used to run host tests on a machine without OpenSSL; it is not in the shipped tree, and `docs/VERIFICATION.md` §5 says exactly what it was and why. |
| Was this project submitted to any other hackathon, grant or bounty? | **No.** This is its first submission anywhere. |
| Is the program deployed? | **No.** No cluster, no users, no TVL. |

## 2. Provenance of the design

Written during the Colosseum "Crypto World's Fair" build window (2026-09-14 to
2026-10-12). The design drawings, the threat model and the documentation were
produced in that window alongside the code; nothing here predates it.

## 3. What is *not* original, stated plainly

The mechanics are known art, and claiming otherwise would be the fastest way to
lose a technical reviewer's trust.

- **Token streaming and vesting with cliffs** is a solved, well-documented
  technique, and products exist that do it well. `cliff`/`linear`/`floor-division`
  vesting is textbook.
- **Multisig and threshold custody** is solved by Squads, which is why Bulkhead's
  authority is *designed to be* a Squads v4 vault PDA rather than a reimplementation
  of one.
- **Policy-based spending limits** exist in several treasury products.

**The contribution is not a mechanism.** It is the combination, and specifically
the adversarial stance: taking the *operator's own key* as the threat, and building
the vault so that compromising it yields grief rather than theft — with the
residuals enumerated before an auditor has to find them. `docs/COMPETITORS.md` §4
lists the places where this difference is thin or absent, because a disclosure that
only lists strengths is not a disclosure.

## 4. A name change, and why

This project was initially called **Keel**. It was renamed to **Bulkhead** after
finding that sec3 has published an audit report for a different Solana project
named "Keel" (an SVM ALM Controller). Two unrelated Solana projects sharing a name
would create a real risk of a reader attributing one's audit findings to the other,
which is precisely the kind of confusion a security-focused project cannot afford.

"Bulkhead" is the term for a partition that divides a vessel into compartments so
that a breach floods one compartment rather than the ship. That is the property the
program provides, so the rename improved the name as well as the disambiguation.

## 5. Disclosures we are volunteering

Not required, and included because the alternative is a reviewer discovering them.

- **The integration test suite has never been executed.** `tests/bulkhead.test.ts`
  is written and is 1,540 lines; no Anchor CLI on the development machine means no
  `.so` and no bankrun. `docs/VERIFICATION.md` §6 lists everything unrun. Claiming
  a passing suite here would be a straightforward lie, and it would be caught by the
  first CI run.
- **The front end runs against a mock adapter.** `createOnchainAdapter()` is a
  declared stub that throws; the UI is exercised by 32 tests against
  `createMockAdapter()`. Nothing in the demo is faked, but nothing in the demo is
  on-chain either, until Stage 2.1 of `ROADMAP.md` is done.
- **The upgrade authority is a single key.** Stated in `ARCHITECTURE.md` §11 and
  listed as a Stage 0 blocker. Until it is a multisig, every invariant in this
  repository is a statement about the current binary, not a guarantee.
- **Six limitations are documented before the audit** rather than left for it,
  including the one we consider the largest unaddressed risk (mint extensions are
  not inspected, so a transfer-fee mint shortchanges the recipient on payout).
- **Contact details in the submission are placeholders and must be filled in
  before the application is sent.** They are marked as such where they appear.

## 6. What a reviewer should assume

Assume the code is the work of a small team that took the security framing
seriously and did not have an audit budget, and that everything in the repository
is intended to be checked rather than believed. `docs/AUDIT_SCOPE.md` §5 points at
the parts we are least confident about, which is a strange thing to do if the goal
were to look finished.
