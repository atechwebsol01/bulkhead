# Bulkhead — frontend

Programmable streaming treasury vaults for Solana teams, with a spend firewall.
This package is the Next.js 15 App Router frontend. The Anchor program, its tests
and the `/docs` sources live outside this directory and are owned separately.

## Requirements

- Node 22
- npm 10+

## Run it

```bash
cd app
npm install
npm run dev      # http://localhost:3000
```

Other scripts:

```bash
npm run build    # production build
npm run lint     # eslint (next/core-web-vitals + next/typescript)
npm test         # vitest, unit tests only
npm run start    # serve the production build
```

The app is designed to build and demo with **no wallet and no RPC**. Everything
chain-related goes through `lib/bulkhead.ts`, which is backed by a deterministic
in-memory mock in this build.

## Environment

Copy `.env.example` to `.env.local`. None of these are required for the mock
build; they are read so the on-chain adapter can be dropped in without code
changes.

| Variable | Meaning |
| --- | --- |
| `NEXT_PUBLIC_SOLANA_CLUSTER` | `localnet` \| `devnet` \| `mainnet-beta`. Defaults to `devnet`. |
| `NEXT_PUBLIC_RPC_URL` | RPC endpoint used by the wallet connection. |
| `NEXT_PUBLIC_BULKHEAD_PROGRAM_ID` | Public key of the deployed program. |

## Routes

| Route | What it is |
| --- | --- |
| `/` | Landing: positioning, threat framing, containment diagram, features, integrations, roadmap, FAQ. |
| `/app` | Dashboard: protocol stats, vault list, create-vault flow. |
| `/app/vault/[address]` | Vault detail: policy, containment controls, streams table, allow-list, treasury actions. |
| `/docs` | Renders every `../docs/*.md` at build time. Shows a placeholder when the directory is empty. |
| `/security` | Threat model, invariants, blast radius of a stolen key, disclosure policy. |

## The data layer

`lib/bulkhead.ts` is the only module that touches chain state. It exports:

- the view types (`VaultView`, `StreamView`, `PolicyView`, `ProtocolView`, …),
- `useBulkhead()` — the hook every screen uses,
- `computeVested()` — the pure vesting function. It mirrors the program's branch
  order deliberately; `vesting.ts` documents the one difference that is
  unavoidable, where the on-chain helper returns a `Result` and this one cannot,
- `createMockAdapter()` — the default, deterministic implementation,
- `createOnchainAdapter()` — the real one, currently a TODO that throws.

`useBulkhead()` is intentionally synchronous in feel and returns plain view
models so components never import `@solana/web3.js`.

### Swapping the mock for the on-chain adapter

1. Implement `createOnchainAdapter()` in `lib/bulkhead.ts`. The shape you must
   satisfy is the exported `BulkheadAdapter` interface:

   ```ts
   getProtocol(): Promise<ProtocolView>
   getVaults(): Promise<VaultView[]>
   getStreams(vault: string): Promise<StreamView[]>
   getAllowlist(vault: string): Promise<string[]>
   createVault(policy, guardian, mint): Promise<string>
   updatePolicy(vault, policy): Promise<void>
   setGuardian(vault, guardian): Promise<void>
   setPaused(vault, paused): Promise<void>
   setFrozen(vault, frozen): Promise<void>
   fundVault(vault, amount): Promise<void>
   withdrawUnallocated(vault, amount): Promise<void>
   setRecipientAllowed(vault, recipient, allowed): Promise<void>
   createStream(args): Promise<string>
   activateStream(stream): Promise<void>
   withdrawStream(stream): Promise<void>
   cancelStream(stream): Promise<void>
   closeStream(stream): Promise<void>
   transferStream(stream, newRecipient): Promise<void>
   ```

2. Return it from `resolveAdapter()` instead of `createMockAdapter()`:

   ```ts
   function resolveAdapter(): BulkheadAdapter {
     if (!singleton) singleton = createOnchainAdapter(); // was createMockAdapter(cluster)
     return singleton;
   }
   ```

3. Nothing in `components/` or `app/` needs to change. Screens read view models;
   the mapping from Anchor account layouts to those view models lives entirely
   in the adapter. Use `AnchorProvider` from `@coral-xyz/anchor` with the
   `Connection` and wallet already provided by `components/Providers.tsx`.

Fees, decimals and the allow-list already have read paths, so the dashboard,
policy editor and allow-list manager work unchanged.

## Layout

```
app/
  app/                     # routes (App Router)
    app/                   # /app dashboard + vault detail
    docs/                  # /docs
    security/              # /security
    globals.css            # design tokens (@theme), base, motion
    layout.tsx             # fonts + metadata
  components/
    ui/                    # primitives: Button, Card, Badge, Modal, Field, Address, Amount…
    app/                   # dashboard + vault feature components
    landing/               # landing sections
  lib/
    bulkhead.ts            # typed interface, hook, adapter resolution
    mock-adapter.ts        # deterministic in-memory implementation
    vesting.ts             # computeVested (pure, unit-tested)
    format.ts              # amount/duration/address formatting (pure, unit-tested)
    markdown.tsx           # tiny Markdown -> React renderer
    docs.ts                # reads ../docs/*.md at build time
    mints.ts, datetime.ts
    __tests__/             # vitest specs
```

## Design system

Tokens live in `app/globals.css` under `@theme` (Tailwind CSS v4, CSS-first):
a near-black canvas, layered surfaces, one amber accent, and semantic
success/warn/danger tones, all in OKLCH. A full `prefers-color-scheme: light`
palette is defined alongside it. Inter is the UI face, JetBrains Mono is used for
every address, amount and timestamp, all with `tabular-nums`. Focus rings are
global; reduced-motion is respected.

## Notes and known gaps

- The mock is a state machine, not a chain simulation: there are no transactions
  and no signing. Reads are public; writes require `connect()`.
- The mock's demo wallet (`Ate5Bu1kDemoWa11et…`) is treated as each vault's
  authority so every control is exercisable without a wallet extension.
- Vault reads are not yet scoped to the connected wallet's authority. A real
  adapter would filter by `authority == wallet`.
- `computeVested` is the source of truth for the UI, and it mirrors
  `programs/bulkhead/src/math.rs::vested_amount` branch for branch — including the
  *order* of the guards, which is load-bearing. If the program changes its vesting
  math, this function and its tests must change with it. The two are pinned
  together by `app/lib/__tests__/vesting.test.ts`, which covers the inverted-
  schedule case where an earlier revision of this file silently disagreed with the
  chain about whether a stream had vested.
