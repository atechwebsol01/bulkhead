# Bulkhead

**Programmable streaming treasury vaults for Solana teams — with a spend firewall.**

Bulkhead separates **custody** from **spending authority**. Tokens sit in a
program-owned vault. The authority can only spend through policy-bounded
vesting streams. If the authority key leaks, every new commitment lands in a
timelock, the guardian freezes the vault, and **the attacker inherits a vault
that will not let them take anything** — while recipients can still withdraw
what they have already earned.

Built for [Colosseum](https://www.colosseum.org/) and applying to the
[Vaultline Security Audit Grant](https://superteam.fun/earn).

---

## The problem, concretely

A Solana team's treasury is normally one of two things:

| Approach | Can express "pay this contributor 6,000 USDC over 90 days" | Blast radius of a leaked key |
|---|---|---|
| A hot key | No — someone wires it manually every time | **Total.** Everything, instantly. |
| A multisig (Squads, Realms) | No — a multisig approves transactions, it cannot meter them | Bounded by *N-of-M* signers, but a single approved transfer is unbounded |

Neither can express *time*. So teams fall back on running payroll from a hot
key, and the hot key is the entire treasury.

Bulkhead is the missing third option: a vault whose *outflows* are bounded by
policy, so that custody can be strong (a Squads vault PDA) while spending stays
operationally easy.

### The containment property

This is the sentence the design is built around:

> A compromised authority key can **grief** — it can open useless streams, waste
> fees, and force a freeze — but it **cannot steal**, and it **cannot block a
> recipient from claiming what has already vested**.

Everything in the program is arranged so that sentence stays true.

---

## How it works

```
                          ┌──────────────────────────────┐
   create_vault(policy)   │          VaultPolicy         │
   ──────────────────────▶│  per-stream cap              │
                          │  total-commitment cap        │
                          │  per-epoch cap + epoch       │
                          │  min/max duration            │
                          │  timelock                    │
                          │  recipient allow-list        │
                          └──────────────┬───────────────┘
                                         │ enforced on create_stream
                                         ▼
   fund_vault  ──▶  ┌───────────┐   ┌──────────────────────────────────┐
                    │   Vault   │──▶│  Stream 0 ─ Pending ─▶ Active ─▶ │──▶ withdraw_stream
   (anyone)         │  + token  │   │  Stream 1                       │──▶ (recipient, always)
                    │  account  │   │  Stream 2                       │──▶ withdraw_stream
                    └───────────┘   └──────────────────────────────────┘
                          ▲
        guardian_set_frozen│       ┌──────────────────────────────┐
        (guardian ONLY,   │       │  outstanding = Σ(total − wd) │
         never liftable   │       │  available = balance − out.  │
         by the authority)│       └──────────────────────────────┘
```

### Three separate keys, three separate powers

| Key | Can | **Cannot** |
|---|---|---|
| **authority** — a Squads v4 vault PDA in production | create streams within policy, cancel cancellable streams, withdraw *uncommitted* funds, rotate itself (2-step) | unilaterally exceed any policy cap; **lift a guardian freeze** |
| **guardian** — a separate key, ideally a cold or team-held one | freeze, and lift its own freeze | spend anything, or block a recipient's withdrawal |
| **recipient** | withdraw vested funds; reassign their own stream | withdraw more than has vested |

The asymmetry is deliberate: the guardian can only ever *stop* things, and the
authority can never *undo* the stop. That is what makes the freeze a genuine
containment rather than a suggestion.

---

## Reference

### Instructions

| # | Instruction | Caller | Notes |
|---|---|---|---|
| 1 | `initialize_protocol` | deployer | one-time; fee capped at 100 bps |
| 2–6 | `update_protocol_fee`, `update_fee_treasury`, `pause_protocol`, `nominate_admin`, `accept_admin` | admin | admin rotation is 2-step |
| 7 | `create_vault` | creator | creates the vault PDA **and** its token account |
| 8–13 | `update_policy`, `set_guardian`, `nominate_authority`, `accept_authority`, `set_vault_paused`, `guardian_set_frozen` | authority / guardian | policy edits blocked while frozen |
| 14 | `fund_vault` | anyone | credits the *measured* balance delta |
| 15 | `withdraw_unallocated` | authority | only `balance − outstanding` |
| 16–17 | `add_recipient`, `remove_recipient` | authority | allowance PDA; existence *is* the permission |
| 18 | `create_stream` | authority | the whole policy is enforced here |
| 19 | `activate_stream` | anyone | only after the timelock genuinely elapses |
| 20 | `withdraw_stream` | recipient | **never gated by pause, freeze, or any operator state** |
| 21 | `cancel_stream` | authority | vested stays with the recipient |
| 22 | `close_stream` | anyone | rent goes to the creator, never the caller |
| 23 | `transfer_stream` | recipient | re-gated by the allow-list |

### PDAs — all derived, none stored

| PDA | Seeds |
|---|---|
| `ProtocolConfig` | `[b"protocol"]` |
| `Vault` | `[b"vault", creator, mint]` |
| vault token account | `[b"vault_tokens", vault]` |
| `Stream` | `[b"stream", vault, index.to_le_bytes()]` |
| `RecipientAllowance` | `[b"allowance", vault, recipient]` |

No bump is ever stored. Every PDA is validated at use time against the
*canonical* bump, which removes the "stale stored bump" bug class outright.

Note that the vault is seeded on **`creator`**, not on `authority`. Seeding a
PDA on a mutable field means an authority handover silently relocates the
vault — orphaning its token account and every live stream. There is a
regression test for exactly this in `tests/bulkhead.test.ts`.

---

## Repository layout

```
bulkhead/
├── programs/bulkhead/          ← the entire audit surface (1,841 LOC)
│   └── src/
│       ├── lib.rs              # program entrypoints
│       ├── state.rs            # ProtocolConfig, VaultPolicy, Vault, Stream, RecipientAllowance
│       ├── math.rs             # vesting + fee arithmetic (host-unit-testable)
│       ├── instructions/       # protocol.rs, vault.rs, stream.rs
│       ├── constants.rs        # hard, compiled-in ceilings
│       ├── errors.rs           # grouped, self-describing error codes
│       └── events.rs
├── tests/bulkhead.test.ts      ← bankrun integration suite
├── scripts/
│   ├── verify-math.mjs         ← independent reimplementation + differential test
│   ├── check-idl.mjs           ← program-id / interface guard
│   └── loc.mjs                 ← reproducible LOC count, with a --check gate
├── docs/                       ← architecture, threat model, invariants, audit scope
├── submission/                 ← Vaultline application, Colosseum kit, pitch deck
├── app/                        ← Next.js front end (out of audit scope)
├── Dockerfile                  ← reproducible pinned build
└── .github/workflows/ci.yml
```

---

## Build and verify

```bash
# Toolchain is pinned by rust-toolchain.toml and Anchor.toml.
anchor build                    # program + IDL
cargo test --manifest-path programs/bulkhead/Cargo.toml --lib --locked
npm test                        # bankrun integration suite
node scripts/verify-math.mjs    # differential verification of the vesting rule
node scripts/check-idl.mjs      # program-id + interface guard
node scripts/loc.mjs            # reproducible LOC count
node scripts/loc.mjs --check    # fails if the quoted LOC figure has drifted
```

Everything above runs in CI (`.github/workflows/ci.yml`), and the
`Dockerfile` pins the Rust toolchain, the Solana platform tools and the Anchor
CLI so that `target/deploy/bulkhead.so` can be rebuilt on a machine that is not
the author's.

See [`docs/VERIFICATION.md`](docs/VERIFICATION.md) for exactly what has been
executed and what has not, stated plainly.

---

## Documentation

| Document | What it is for |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How the pieces fit, and why each choice was made |
| [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) | Adversaries, assets, and the assumptions being made |
| [`docs/INVARIANTS.md`](docs/INVARIANTS.md) | The properties that must hold, and what enforces each |
| [`docs/AUDIT_SCOPE.md`](docs/AUDIT_SCOPE.md) | Exactly what is in scope, file by file, with LOC |
| [`docs/VERIFICATION.md`](docs/VERIFICATION.md) | Execution status: what ran, what did not |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Disclosure policy, key management, operational posture |
| [`docs/PRIOR_WORK_DISCLOSURE.md`](docs/PRIOR_WORK_DISCLOSURE.md) | Every prior/inspirational work, disclosed |
| [`docs/ECONOMICS.md`](docs/ECONOMICS.md) | Fee model and why it is priced this way |
| [`docs/COMPETITORS.md`](docs/COMPETITORS.md) | Honest comparison against Streamflow, Superfluid, Sablier, Squads |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | What happens after the audit |
| [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) | Shot-by-shot demo video script |
| [`docs/DEPENDENCY_PINS.md`](docs/DEPENDENCY_PINS.md) | Every version held back, why, and how to reproduce the decision |
| [`docs/LINES_OF_CODE.md`](docs/LINES_OF_CODE.md) | The audit-scope count, and how it is produced |

---

## Status

**Stage: pre-devnet.** Written and reviewed, not yet deployed. No users, no TVL.
Which is the point: the audit is meant to happen *before* real money is in it,
not after.

`docs/VERIFICATION.md` records precisely which checks have been executed on
which commit — the short version is that the arithmetic and the accounting
invariant are machine-verified, while the on-chain account graph is verified by
review plus a CI build rather than by a local SBF build.

---

## Security

Please do not open a public issue for a security problem.
See [`docs/SECURITY.md`](docs/SECURITY.md).

---

## Licence

MIT — see [`LICENSE`](LICENSE).
