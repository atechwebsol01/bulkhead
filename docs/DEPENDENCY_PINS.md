# Dependency pins and why they exist

Auditing a program means auditing the artefact that will actually be deployed,
not the source tree in the abstract. This file records every place where
Bulkhead deliberately constrains a version, the failure that motivated it, and
how to reproduce the decision. It exists because "it built on my machine" is
not an argument, and because a reader of the lockfile deserves to know why it
contains the versions it does.

## The short version

`Cargo.lock` is committed and is authoritative. Every build in this repository —
local, CI, Docker — passes `--locked`, so a resolution change cannot be
introduced by accident. Three crates are held below their newest release:

| Crate | Held at | Newest available | Why |
|---|---|---|---|
| `blake3` | 1.5.5 | 1.8.7 | 1.8.x is `edition2024` and drags in the RustCrypto 0.11 generation |
| `borsh` | 1.5.5 | 1.8.1 | 1.8.x is `edition2024` and selects `proc-macro-crate 3.5` |
| `proc-macro-crate` | 3.2.0 | 3.5.0 | 3.5 selects `toml_edit 0.25`, which is `edition2024` |

Everything else is whatever the MSRV-aware resolver picks for `rust-version =
"1.84"`.

### The one place a version is not a number we typed

The lock contains fourteen `anchor-*` crates, in three groups:

- `anchor-lang` and `anchor-spl` at **`0.31.1`** — the two this program declares
  with `=`;
- **ten** crates at `0.31.2` — `anchor-syn`, the three `anchor-derive-*`, and the six
  `anchor-attribute-*`;
- `anchor-lang-idl` at `0.1.4` and `anchor-lang-idl-spec` at `0.1.0`, which carry
  independent version lines because they are separate crates rather than members of
  the lockstep family.

The middle group moves because `anchor-lang 0.31.1` declares those ten as
`version = "0.31.1"`, which Cargo reads as `^0.31.1` — a range, not a pin. From the
published manifest:

```toml
[dependencies.anchor-derive-accounts]
version = "0.31.1"      # ^0.31.1, so 0.31.2 is selected
```

This is stated precisely because it is **not** the same thing as the three crates
held back above, and an auditor diffing the lock against `Anchor.toml` will notice it:

- `blake3`, `borsh` and `proc-macro-crate` are held down because the newer versions
  are *incompatible* — `edition2024`, which the pinned toolchain cannot parse.
- The Anchor derive family moves to `0.31.2` because upstream's own manifest declares
  that range, and therefore asserts compatibility. It is a patch of the same minor,
  from the same release train, for the Anchor the CLI is pinned to.

Two consequences, stated rather than left implied. First, these are proc-macro
crates: they run at build time on the host, but their *output* is compiled into the
deployed `.so`, so this is not a cosmetic difference — the artefact does depend on
them. Second, reproducibility is unaffected: the exact resolved set is written in
`Cargo.lock`, every build passes `--locked`, and `cargo tree --locked` resolves the
committed tree unchanged (`docs/VERIFICATION.md` §2.6). What is missing is a
human-chosen patch-level pin, not an exact record of what was built.

Forcing the ten down to `0.31.1` is possible — Cargo offers no way to pin a
transitive dependency except by declaring it directly, which is what this program
already does for the Solana family below — but it would mean ten further direct
dependencies whose only purpose is cosmetic, and it would override a compatibility
statement upstream makes explicitly. Aligning the whole family *upward* to `0.31.2`
is the other option and is Stage 0.4 in `docs/ROADMAP.md`: it changes the crate set
the green gates in `docs/VERIFICATION.md` §2 were run against, so it belongs in the
same pass as the first real `anchor build`, where the result can be verified instead
of assumed.

## What actually went wrong

None of this is theoretical — it is the recorded output of the first real
`cargo test` in this repository.

### 1. The manifest was lying about its Solana version

`Anchor.toml` declares `solana_version = "2.1.21"`. Nothing enforced it.
`anchor-lang 0.31.1` depends on `solana-program` with an **unbounded caret
range**:

```toml
# anchor-lang 0.31.1, lang/Cargo.toml
solana-program = "2"
```

Resolved against a crates.io index current as of late 2026 — roughly eighteen
months newer than the Anchor release — that range selects `solana-program
2.3.0`, not 2.1.x. The manifest said "2.1.21", the build silently used "2.3.0",
and the two disagree about which RustCrypto generation they want.

The fix is to make the manifest honest by declaring the version that
`Anchor.toml` already claimed:

```toml
# programs/bulkhead/Cargo.toml
solana-program = "=2.1.21"
```

This is not a hack. A program that is built and tested against Solana 2.1.21
should say so, and the declaration is what makes `Anchor.toml` a statement of
fact rather than a comment. Note also that `solana-program 2.1.21` declares
`rust-version = "1.79.0"`, comfortably below the 1.84.0 pinned in
`rust-toolchain.toml`.

### 2. `edition2024` reached the build, and the toolchain could not parse it

With the Solana family unpinned, `cargo` resolved to crates that cannot be
built at all with the pinned toolchain:

```
error: failed to parse manifest at .../toml_datetime-1.1.2+spec-1.1.0/Cargo.toml
Caused by: feature `edition2024` is required
           The package requires the Cargo feature called `edition2024`, but that
           feature is not stabilized in this version of Cargo (1.84.0)
```

Rust 1.85 stabilised edition 2024. This crate is pinned to 1.84.0 on purpose —
it is the era of the toolchain that Solana 2.1.x's `platform-tools` bundle
ships, and the SBF build uses that bundled compiler regardless of what the host
has installed. So the constraint is not negotiable by upgrading the host.

The MSRV-aware resolver handles most of this. `Cargo` 1.84 stabilised
`resolver.incompatible-rust-versions`, which this repository sets to `fallback`
in `.cargo/config.toml`:

```toml
[resolver]
incompatible-rust-versions = "fallback"
```

With that set, the resolver prefers the newest version still compatible with
`rust-version = "1.84"` instead of the newest version full stop. It correctly
downgraded `toml_datetime`, `indexmap`, `hashbrown`, `zeroize` and
`unicode-segmentation`.

It could not fix `blake3`, `borsh` or `proc-macro-crate`, because **those three
declare no MSRV at all** — or declare one below 1.85 — while nevertheless using
`edition2024` syntax in their manifests. A crate that says "I am compatible with
Rust 1.60" and then requires edition 2024 is internally inconsistent, and no
resolver policy can detect that. They must be pinned explicitly.

### 3. Two pins removed nine crates

The transitive damage was the interesting part. Pinning `blake3` alone removed
the entire 2026 RustCrypto generation:

```
 Downgrading blake3 v1.8.7 -> v1.5.5
    Removing block-buffer v0.12.1
    Removing cmov v0.5.4
 Downgrading constant_time_eq v0.4.2 -> v0.3.1
    Removing cpufeatures v0.3.1
    Removing crypto-common v0.2.2
    Removing ctutils v0.4.3
    Removing digest v0.11.3
    Removing hybrid-array v0.4.15
```

And `proc-macro-crate` removed four more:

```
 Downgrading proc-macro-crate v3.5.0 -> v3.2.0
    Removing toml_datetime v1.0.1+spec-1.1.0
    Removing toml_edit v0.25.5+spec-1.1.0
    Removing toml_parser v1.0.10+spec-1.1.0
    Removing winnow v1.0.4
```

Every one of those crates is *compiled from source into the build*, either into
the host-side proc-macro graph or into the SBF artefact. Reducing their count
from thirteen unauditable 2026 releases to three era-correct one-line pins is
the entire point.

## Reproducing the direction, not just the result

The commands below are how the lock reached its current state. They are recorded
so that the reasoning can be re-derived rather than taken on faith. They require
a toolchain that can *parse* `edition2024` manifests (`stable` is sufficient);
that toolchain is used only as a resolution tool and is **not** the toolchain
the project builds with.

```bash
# Pin the Solana family declared in Anchor.toml (this is a manifest edit).
# Then, to force the three unresolvable crates down:

cargo update -p blake3@1.8.7           --precise 1.5.5
cargo update -p borsh@1.8.1            --precise 1.5.5
cargo update -p proc-macro-crate@3.5.0 --precise 3.2.0
```

Afterwards, confirm the lock contains no crate that the shipped toolchain cannot
parse:

```bash
# Must succeed with the pinned 1.84.0 toolchain, using the lock as-is.
cargo test --manifest-path programs/bulkhead/Cargo.toml --lib --locked
```

That last command is the real test. It is not a smoke test of the pins; it is
the proof that the committed lockfile and the pinned toolchain describe the same
world.

## Why this is a security property, not housekeeping

A streaming treasury vault is attacked through its dependency graph as readily
as through its logic. Three concrete reasons this file exists:

1. **Determinism.** An audit of `bulkhead` is meaningless if the next `cargo
   build` compiles different arithmetic. Pinning the Solana family to the
   version in `Anchor.toml` means the reviewed artefact is the deployed
   artefact.
2. **Surface minimisation.** The 0.11 RustCrypto generation and the `toml_edit
   0.25` line are code that would otherwise be compiled into, or linked beside,
   the program. Bulkhead neither needs nor reviews them. Removing them removes
   them from the audit's scope, which is a real reduction in risk — not a
   cosmetic lockfile diff.
3. **The declared deployment target is Solana 2.1.x.** Building against
   `solana-program 2.3.0` while deploying to a 2.1.x cluster would mean the
   audited bytecode was produced against a different runtime than the one it
   runs on. Pinning closes that gap.

## The JavaScript side, where the same problem has a different shape

The doctrine above applies to the JS workspace too, and for a while it did not.

The root `package.json` declares the test and tooling dependencies, and no
`package-lock.json` was committed for it — which made `npm ci` impossible and
`npm install` non-deterministic. That is the JS equivalent of the `edition2024`
failure recorded above: the artefact the integration suite runs against would be
whatever the registry served that day, while a `Cargo.lock` sitting next to it pins
every Rust crate exactly. A root lockfile is now committed and CI installs with
`npm ci`.

Two JS-specific notes, because the problem is genuinely harder here than in Cargo:

1. **A peer range cannot be overridden, only ignored.** `anchor-bankrun@0.5.0`
   declares `@coral-xyz/anchor ^0.30.0`, which excludes the 0.31.1 the program is
   built against. npm's `overrides` forces the resolved *version* but does not
   rewrite the range the peer was declared with, so npm still evaluates 0.31.1
   against `^0.30.0`, sees a conflict, and aborts. `.npmrc` therefore sets
   `legacy-peer-deps=true` — a real cost, recorded rather than hidden: automated
   peer validation is off for this repository. The trade is deliberate. Installing
   a 0.30 client beside a 0.31-format IDL would deserialise wrongly, and that is
   worse than losing a check on a range the override has already decided.

2. **The client version is part of the interface.** `app/package.json` requested
   `@coral-xyz/anchor ^0.32.1` while the program is built with 0.31.1. The client
   consumes the IDL that the program's toolchain emits, so the IDL format is a
   function of the Anchor version that produced it. The client is pinned to
   `0.31.1` and the frontend suite was re-run green against it rather than the pin
   being asserted — see `docs/VERIFICATION.md` §2.5 and §3.14.

The recurring pattern, on both sides of the stack: a version that has to match
exactly is declared with a range by someone else.

## Note on `Cargo.lock` for a library

`programs/bulkhead` produces a `cdylib`, and the conventional advice for
libraries is to gitignore `Cargo.lock`. That convention does not apply to
programs that are deployed as fixed bytecode. The lock is committed
deliberately, and the `.gitignore` in this repository does not exclude it.
