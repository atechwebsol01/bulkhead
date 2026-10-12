# Security policy

## Reporting a vulnerability

**Please do not open a public issue for a vulnerability.** Use either channel:

| Channel | Address |
|---|---|
| Email | `security@bulkhead.dev` *(placeholder — set before publication)* |
| GitHub | private advisory via the repository's Security tab |

Include: the affected instruction or file, the sequence of calls required, the
result you observed, and what you expected instead. A failing test is the best
possible report; a project built on differential testing is happy to receive one.

**Response expectations.** Acknowledgement within 72 hours. Assessment within
7 days. A public advisory written jointly with the reporter once a fix is
available, with credit unless you ask otherwise.

## Scope

In scope: the on-chain program in `programs/bulkhead`, and specifically the four
containment claims in `docs/AUDIT_SCOPE.md` §4.

Out of scope: the front end (`app/`), the test suite, and the build scripts. A bug
in `app/` that causes an operator to sign something unintended is *interesting* and
worth reporting, but it will be triaged as a UI defect rather than a program
vulnerability.

**There is no bug bounty and no deployed program.** The program is pre-devnet, is
not deployed on any cluster, holds no funds, and has no users. Reports are still
welcome and are still worth writing down.

## Current security posture, stated plainly

This project's central claim is *not* "no bugs". It is:

> A compromised authority key can grief, but cannot steal.

Which is a claim about blast radius, and which is only meaningful if the failure
modes are known and bounded. Accordingly, `docs/THREAT_MODEL.md` lists 18 threats
with residual severities and `docs/AUDIT_SCOPE.md` §6 lists six accepted or open
limitations **before** the audit, so that an auditor's time goes into the parts we
are unsure about rather than the parts we have already conceded.

Notably, the following are *known and disclosed* rather than discovered:

- A lost guardian key while the vault is frozen permanently disables every
  authority action. Recipients are unaffected by design. (`THREAT_MODEL.md` T13)
- `withdraw_unallocated` has no timelock. (`THREAT_MODEL.md` T1, L2)
- Mint extensions are not inspected, so a transfer-fee mint shortchanges the
  recipient on payout and a transfer-hook mint introduces a CPI we did not intend.
  (`THREAT_MODEL.md` L4)
- The upgrade authority is a single key at present. (`ARCHITECTURE.md` §11)

## Verification before you trust anything

`docs/VERIFICATION.md` records what has been **executed** and, in §6, what has
**not**. The short version: the Rust host unit tests, `clippy -D warnings` and the
independent arithmetic oracle were run and are green; the bankrun integration suite
has never been executed because the Anchor CLI is not installed on this machine. Do
not read a green checkmark in CI as covering code that CI has never run.

## Practices in place

| Practice | Where |
|---|---|
| Exact dependency pins; `--locked` on every build | `docs/DEPENDENCY_PINS.md`, `Dockerfile`, `.github/workflows/ci.yml` |
| `overflow-checks` on in the release profile | `Cargo.toml` (`[profile.release]`) |
| An independent reimplementation of the arithmetic | `scripts/verify-math.mjs` |
| Program-id consistency enforced in three places | `scripts/check-idl.mjs` |
| No stored PDA bumps; canonical bumps only | `docs/INVARIANTS.md` §D3 |
| A written threat model with explicit residuals | `docs/THREAT_MODEL.md` |
| Security-relevant design notes at the point of code | module docs in `state.rs`, `lib.rs`, `instructions/stream.rs` |

## Planned

- An on-chain `security.txt` (via `solana-security-txt`) so that a contact is
  discoverable from the program account itself, not only from this repository.
- A CVE-style advisory history in `docs/advisories/`, even if it is empty for a
  while. A project that has never written one down has not decided how it will.
- Guardian and upgrade authority both behind a Squads v4 multisig before mainnet.
