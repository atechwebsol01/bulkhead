# Lines of code

The Vaultline application requires an approximate LOC figure. This is the number,
how it was produced, and what it excludes — because a LOC count that cannot be
reproduced is a guess, and the stated figure is a commitment about how big the
review is.

## The audit-scope figure

> **1,841 lines of code — 2,812 lines total — across 10 files.**

Reproduce with:

```bash
node scripts/loc.mjs
```

The script counts Rust and TypeScript source under `programs/`, `tests/`, `scripts/`
and `app/`, and deliberately excludes `node_modules`, `.next`, `target`, and any
generated file. It distinguishes **code** (non-blank, non-comment) from **total**
(every line) rather than reporting one number, because the difference here is large
and an auditor's workload tracks code lines while a reviewer's reading time tracks
totals.

## Program breakdown — the part being audited

| File | Code | Total | Blank |
|---|---:|---:|---:|
| `src/instructions/stream.rs` | 543 | 842 | 299 |
| `src/instructions/vault.rs` | 436 | 666 | 230 |
| `src/state.rs` | 242 | 397 | 155 |
| `src/math.rs` | 157 | 243 | 86 |
| `src/events.rs` | 139 | 172 | 33 |
| `src/lib.rs` | 111 | 202 | 91 |
| `src/instructions/protocol.rs` | 101 | 126 | 25 |
| `src/errors.rs` | 78 | 92 | 14 |
| `src/constants.rs` | 28 | 65 | 37 |
| `src/instructions/mod.rs` | 6 | 7 | 1 |
| **total** | **1,841** | **2,812** | **971** |

## Everything else in the repository

| Area | Files | Code | Total |
|---|---:|---:|---:|
| Program integration tests (`tests/`) | 1 | 1,540 | 1,810 |
| Repo tooling (`scripts/`) | 3 | 782 | 1,095 |
| Front end (`app/`) | 60 | 5,713 | 6,469 |
| **repository total** | **74** | **9,876** | **12,186** |

## What the v1 estimate got wrong

The first estimate written for this project was "about 1,200 lines for the
program". The real figure is 1,841 code / 2,812 total, and the gap is informative
rather than embarrassing:

- **`errors.rs` grew and then shrank.** 42 variants were written; enumerating them
  against the instruction set found five that no instruction could raise, and they
  were removed. Forty-two error variants looked like thoroughness and was mostly
  noise. (`docs/VERIFICATION.md` §3.9)
- **`events.rs` is 139 code lines of pure interface.** Every state change emits, an
  event's fields are a public API, and widening a field is a breaking change for
  indexers. An event you did not want to support is more expensive to add later
  than one you over-specified now, so this is deliberate rather than leftover.
- **The comments are the feature.** 971 of 2,812 lines are blank and a large share
  of the rest are comments. This is not accidental: the design's load-bearing
  claims are about *what an auditor can check by inspection*, and invariant B5's
  totality is only worth anything if the freeze table is written at the top of
  `guardian_set_frozen` where a reviewer will read it. The code:total ratio (~65%)
  is a deliberate choice for a 1,800-line program whose whole pitch is auditability.
  The same choice would be wrong for a 50,000-line one.

## Why the figure is the program, not the repository

The required field is the size of the thing being reviewed. Quoting 9,876 would be
quoting the repo, which inflates the number by 5× and tells an auditor nothing about
their own workload. The front end is described separately, above and in
`docs/AUDIT_SCOPE.md` §3, and the integration suite separately again — because in
this project the test suite is an artefact that deserves review too, given that its
results have not been produced yet (`docs/VERIFICATION.md` §6).

## Methodology notes

- Comment detection is line-based: a line whose first non-whitespace characters are
  `//`, `///`, `//!`, `/*`, `*`, or `*/` counts as a comment. A line of code with a
  trailing comment counts as code. This slightly over-counts comments and
  under-counts code, which is the conservative direction for a figure an auditor
  will plan against.
- Blank lines are counted separately and are never included in "code".
- `node scripts/loc.mjs --check` runs in CI and fails if the program's code-line
  count drifts more than 25 lines from the figure this document quotes. The
  tolerance is deliberate: a one-line edit is not a re-quote and a fifty-line one
  is. This is the mechanism that keeps the number in the Vaultline application from
  quietly becoming false, and the constant it compares against
  (`EXPECTED_PROGRAM_CODE` in `scripts/loc.mjs`) names the four documents that must
  be updated alongside it.
- The script is the same one quoted here, so the two can only disagree if the
  script is changed — and changing it changes this file's number, which is the
  point of citing a script rather than a shell command.
