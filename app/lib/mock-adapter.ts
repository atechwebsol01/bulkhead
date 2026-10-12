/**
 * Deterministic in-memory implementation of the Bulkhead protocol surface.
 *
 * This exists so the entire UI — every screen, empty state and action — builds,
 * runs and demos with no RPC endpoint and no wallet installed. It is *not* a
 * chain simulation: no transactions, no signatures. It is a state machine that
 * enforces the same policy rules the Anchor program enforces, so the UI has
 * something honest to render against.
 *
 * Swap it out by returning a different implementation of `BulkheadAdapter`
 * from `resolveAdapter()` in `./bulkhead`.
 */

import { decimalsForMint } from "./mints";
import { computeVested } from "./vesting";
import type {
  BulkheadAdapter,
  Cluster,
  CreateStreamArgs,
  PolicyView,
  ProtocolView,
  StreamState,
  StreamView,
  VaultView,
} from "./bulkhead";

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const DAY = 86_400n;
const HOUR = 3_600n;

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Deterministic base58-shaped address generator for entities created at runtime. */
function pseudoAddress(prefix: string, seed: number): string {
  let state = (seed * 2_654_435_761) % 2_147_483_647 || 1;
  let out = prefix;
  while (out.length < 44) {
    state = (state * 48_271) % 2_147_483_647;
    out += BASE58[state % BASE58.length];
  }
  return out.slice(0, 44);
}

function now(): bigint {
  return BigInt(Math.floor(Date.now() / 1000));
}

function maxBig(a: bigint, b: bigint): bigint {
  return a > b ? a : b;
}

function sum(values: bigint[]): bigint {
  return values.reduce((acc, v) => acc + v, 0n);
}

function emptyPolicy(): PolicyView {
  return {
    maxStreamAmount: 0n,
    maxTotalCommitment: 0n,
    minStreamDuration: 0n,
    maxStreamDuration: 0n,
    perEpochCap: 0n,
    epochSeconds: 30n * DAY,
    requireAllowlist: false,
    timelockSeconds: 0n,
  };
}

/* -------------------------------------------------------------------------- */
/* Internal record shapes                                                     */
/* -------------------------------------------------------------------------- */

type MockVault = {
  address: string;
  authority: string;
  guardian: string;
  mint: string;
  tokenAccount: string;
  totalDeposited: bigint;
  totalStreamed: bigint;
  paused: boolean;
  frozen: boolean;
  epochStart: bigint;
  epochSpent: bigint;
  policy: PolicyView;
  allowlist: Set<string>;
};

type MockStream = {
  address: string;
  vault: string;
  recipient: string;
  totalAmount: bigint;
  withdrawn: bigint;
  startTs: bigint;
  cliffTs: bigint;
  endTs: bigint;
  executableAt: bigint;
  cancellable: boolean;
  cancelled: boolean;
  cancelledAt?: bigint;
  state: StreamState;
};

/* -------------------------------------------------------------------------- */
/* Seed data                                                                  */
/* -------------------------------------------------------------------------- */

const ADMIN = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const FEE_TREASURY = "Bu1kFeeTreasury11111111111111111111111111";
const MOCK_WALLET = "Ate5Bu1kDemoWa11et7Xm2QwR8cJ4nH9pL";

const USDC = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"; // devnet USDC, 6dp
const WSOL = "So11111111111111111111111111111111111111112"; // wrapped SOL, 9dp

const SQUADS = "Squads4Vau1t7Xm2QwR8cJ4nH9pL3sD7vZ6t";

const R = {
  ada: "Ao5kD2mQ9vR4tX8cJ3nH7pL5sZ1wY6bF",
  boris: "Ct7mE3nR1wS5yZ9dK4pM8qN6tA2xV7cH",
  chen: "Dv9nF4pS2xT6zA1eL5qN9rP7uB3yW8dJ",
  dara: "Ew1pG5qT3yU7aB2fM6rP1sQ8vC4zX9eK",
  elias: "Fx2qH6rU4zV8bC3gN7sQ2tR9wD5aY1fM",
  farah: "Gy3rJ7sV5aW9cD4hP8tR3uS1xD6bZ2gN",
  gita: "Hz4sK8tW6bX1dE5jQ9uS4vT2yE7cA3hP",
  hassan: "Ja5tL9uX7cY2eF6kR1vT5wU3zF8dB4jQ",
} as const;

const VAULT_A = "Vau1tPayro11Usdc7Qm2XwR8cJ4nH9pL3sD7vZ";
const VAULT_B = "Vau1tOps7So19Qm4XwR2cJ8nH5pL9sD3vZ7t";

/* -------------------------------------------------------------------------- */
/* Adapter                                                                    */
/* -------------------------------------------------------------------------- */

export function createMockAdapter(cluster: Cluster): BulkheadAdapter {
  const t0 = now();
  const addrSeq = { n: 900 };

  const streams: MockStream[] = [];
  let wallet: string | null = null;

  const vaultA: MockVault = {
    address: VAULT_A,
    authority: SQUADS,
    guardian: "Guard1an7Xk2Qm9VtR4YwXcJ8sD3nH5pZ",
    mint: USDC,
    tokenAccount: "Tok7Payro11Usdc4XwR8cJ2nH9pL3sD7vZ5Qm",
    totalDeposited: 500_000n * 1_000_000n,
    totalStreamed: 0n, // recomputed from seed below
    paused: false,
    frozen: false,
    epochStart: t0 - 9n * DAY,
    epochSpent: 18_000n * 1_000_000n,
    policy: {
      maxStreamAmount: 25_000n * 1_000_000n,
      maxTotalCommitment: 400_000n * 1_000_000n,
      minStreamDuration: 7n * DAY,
      maxStreamDuration: 4n * 365n * DAY,
      perEpochCap: 120_000n * 1_000_000n,
      epochSeconds: 30n * DAY,
      requireAllowlist: true,
      timelockSeconds: 24n * HOUR,
    },
    allowlist: new Set([R.ada, R.boris, R.chen, R.dara, R.elias]),
  };

  const vaultB: MockVault = {
    address: VAULT_B,
    authority: SQUADS,
    guardian: "Guard1an7Xk2Qm9VtR4YwXcJ8sD3nH5pZ",
    mint: WSOL,
    tokenAccount: "Tok7Ops7So19XwR4cJ2nH8pL5sD3vZ9tQm",
    totalDeposited: 1_200n * 1_000_000_000n,
    totalStreamed: 0n,
    paused: false,
    frozen: false,
    epochStart: t0 - 2n * DAY,
    epochSpent: 4n * 1_000_000_000n,
    policy: {
      ...emptyPolicy(),
      maxStreamAmount: 0n,
      maxTotalCommitment: 1_000n * 1_000_000_000n,
      minStreamDuration: 1n * DAY,
      maxStreamDuration: 2n * 365n * DAY,
      perEpochCap: 250n * 1_000_000_000n,
      epochSeconds: 7n * DAY,
      requireAllowlist: false,
      timelockSeconds: 48n * HOUR,
    },
    allowlist: new Set<string>(),
  };

  const usdc = (n: bigint) => n * 1_000_000n;
  const sol = (n: bigint) => n * 1_000_000_000n;

  streams.push(
    {
      address: pseudoAddress("Str3am", 1),
      vault: VAULT_A,
      recipient: R.ada,
      totalAmount: usdc(96_000n),
      withdrawn: usdc(24_000n),
      startTs: t0 - 45n * DAY,
      cliffTs: t0 - 45n * DAY,
      endTs: t0 + 135n * DAY,
      executableAt: 0n,
      cancellable: true,
      cancelled: false,
      state: "active",
    },
    {
      address: pseudoAddress("Str3am", 2),
      vault: VAULT_A,
      recipient: R.boris,
      totalAmount: usdc(48_000n),
      withdrawn: 0n,
      startTs: t0 - 12n * DAY,
      cliffTs: t0 + 18n * DAY, // cliff still ahead: active but nothing vested yet
      endTs: t0 + 353n * DAY,
      executableAt: 0n,
      cancellable: true,
      cancelled: false,
      state: "active",
    },
    {
      address: pseudoAddress("Str3am", 3),
      vault: VAULT_A,
      recipient: R.chen,
      totalAmount: usdc(12_000n),
      withdrawn: usdc(12_000n),
      startTs: t0 - 200n * DAY,
      cliffTs: t0 - 200n * DAY,
      endTs: t0 - 80n * DAY,
      executableAt: 0n,
      cancellable: false,
      cancelled: false,
      state: "completed",
    },
    {
      address: pseudoAddress("Str3am", 4),
      vault: VAULT_A,
      recipient: R.dara,
      totalAmount: usdc(30_000n),
      withdrawn: 0n,
      startTs: t0 + 2n * DAY,
      cliffTs: t0 + 2n * DAY,
      endTs: t0 + 122n * DAY,
      executableAt: t0 + 20n * HOUR, // timelock window still open
      cancellable: true,
      cancelled: false,
      state: "pending",
    },
    {
      address: pseudoAddress("Str3am", 5),
      vault: VAULT_A,
      recipient: R.elias,
      totalAmount: usdc(20_000n),
      withdrawn: usdc(3_888n),
      startTs: t0 - 60n * DAY,
      cliffTs: t0 - 60n * DAY,
      endTs: t0 + 120n * DAY,
      executableAt: 0n,
      cancellable: true,
      cancelled: true,
      cancelledAt: t0 - 25n * DAY,
      state: "cancelled",
    },
    {
      address: pseudoAddress("Str3am", 6),
      vault: VAULT_B,
      recipient: R.farah,
      totalAmount: sol(300n),
      withdrawn: sol(24n),
      startTs: t0 - 30n * DAY,
      cliffTs: t0 - 30n * DAY,
      endTs: t0 + 335n * DAY,
      executableAt: 0n,
      cancellable: true,
      cancelled: false,
      state: "active",
    },
    {
      address: pseudoAddress("Str3am", 7),
      vault: VAULT_B,
      recipient: R.gita,
      totalAmount: sol(120n),
      withdrawn: 0n,
      startTs: t0 - 5n * DAY,
      cliffTs: t0 - 5n * DAY,
      endTs: t0 + 55n * DAY,
      executableAt: 0n,
      cancellable: true,
      cancelled: false,
      state: "active",
    },
    {
      address: pseudoAddress("Str3am", 8),
      vault: VAULT_B,
      recipient: R.hassan,
      totalAmount: sol(50n),
      withdrawn: sol(50n),
      startTs: t0 - 100n * DAY,
      cliffTs: t0 - 100n * DAY,
      endTs: t0 - 10n * DAY,
      executableAt: 0n,
      cancellable: false,
      cancelled: false,
      state: "completed",
    },
  );

  const vaults: MockVault[] = [vaultA, vaultB];

  // Seed lifetime-streamed totals from the seeded withdrawals.
  for (const vault of vaults) {
    vault.totalStreamed = sum(
      streams.filter((s) => s.vault === vault.address).map((s) => s.withdrawn),
    );
  }

  /* ----------------------------- lookups ---------------------------------- */

  function requireVault(address: string): MockVault {
    const vault = vaults.find((v) => v.address === address);
    if (!vault) throw new Error(`Unknown vault: ${address}`);
    return vault;
  }

  function requireStream(address: string): MockStream {
    const stream = streams.find((s) => s.address === address);
    if (!stream) throw new Error(`Unknown stream: ${address}`);
    return stream;
  }

  function requireWallet(): string {
    if (!wallet) throw new Error("Connect a wallet to sign this transaction.");
    return wallet;
  }

  /** Roll the epoch window forward if it has elapsed. */
  function tick(vault: MockVault): void {
    const t = now();
    const epochSeconds = vault.policy.epochSeconds > 0n ? vault.policy.epochSeconds : 30n * DAY;
    if (t >= vault.epochStart + epochSeconds) {
      const elapsed = (t - vault.epochStart) / epochSeconds;
      vault.epochStart = vault.epochStart + elapsed * epochSeconds;
      vault.epochSpent = 0n;
    }
  }

  function committed(vault: MockVault): bigint {
    return sum(
      streams
        .filter((s) => s.vault === vault.address && (s.state === "active" || s.state === "pending"))
        .map((s) => maxBig(0n, s.totalAmount - s.withdrawn)),
    );
  }

  function toVaultView(vault: MockVault): VaultView {
    tick(vault);
    const vaultStreams = streams.filter((s) => s.vault === vault.address);
    const active = vaultStreams.filter((s) => s.state === "active");
    const outstanding = sum(active.map((s) => maxBig(0n, s.totalAmount - s.withdrawn)));
    const available = maxBig(0n, vault.totalDeposited - outstanding - vault.totalStreamed);
    return {
      address: vault.address,
      authority: vault.authority,
      guardian: vault.guardian,
      mint: vault.mint,
      mintDecimals: decimalsForMint(vault.mint),
      tokenAccount: vault.tokenAccount,
      available,
      outstanding,
      totalDeposited: vault.totalDeposited,
      totalStreamed: vault.totalStreamed,
      streamCount: BigInt(vaultStreams.length),
      activeStreams: BigInt(active.length),
      paused: vault.paused,
      frozen: vault.frozen,
      epochStart: vault.epochStart,
      epochSpent: vault.epochSpent,
      policy: { ...vault.policy },
    };
  }

  function toStreamView(stream: MockStream): StreamView {
    const t = now();
    const vested = computeVested(stream, t);
    const state: StreamState =
      stream.state === "active" && t >= stream.endTs ? "completed" : stream.state;
    const claimable = state === "pending" ? 0n : maxBig(0n, vested - stream.withdrawn);
    return {
      address: stream.address,
      vault: stream.vault,
      recipient: stream.recipient,
      totalAmount: stream.totalAmount,
      withdrawn: stream.withdrawn,
      vested,
      claimable,
      startTs: stream.startTs,
      cliffTs: stream.cliffTs,
      endTs: stream.endTs,
      executableAt: stream.executableAt,
      cancellable: stream.cancellable,
      cancelled: stream.cancelled,
      state,
    };
  }

  function validatePolicy(vault: MockVault, args: CreateStreamArgs): void {
    const p = vault.policy;
    if (args.totalAmount <= 0n) throw new Error("Stream amount must be greater than zero.");
    if (args.endTs <= args.startTs) throw new Error("End time must be after start time.");
    if (args.cliffTs < args.startTs) throw new Error("Cliff cannot precede the start time.");
    if (args.cliffTs > args.endTs) throw new Error("Cliff cannot be after the end time.");

    const duration = args.endTs - args.startTs;
    if (p.minStreamDuration > 0n && duration < p.minStreamDuration)
      throw new Error("Stream duration is below the vault minimum.");
    if (p.maxStreamDuration > 0n && duration > p.maxStreamDuration)
      throw new Error("Stream duration exceeds the vault maximum.");
    if (p.maxStreamAmount > 0n && args.totalAmount > p.maxStreamAmount)
      throw new Error("Stream amount exceeds the per-stream cap.");
    if (p.maxTotalCommitment > 0n && committed(vault) + args.totalAmount > p.maxTotalCommitment)
      throw new Error("Stream would exceed the vault's total commitment cap.");
    if (p.perEpochCap > 0n && vault.epochSpent + args.totalAmount > p.perEpochCap)
      throw new Error("Stream would exceed the per-epoch spend cap.");
    if (p.requireAllowlist && !vault.allowlist.has(args.recipient))
      throw new Error("Recipient is not on the vault allow-list.");
  }

  function mutateVault(address: string): MockVault {
    const vault = requireVault(address);
    if (vault.frozen) throw new Error("Vault is frozen by the guardian.");
    return vault;
  }

  const adapter: BulkheadAdapter = {
    cluster,

    async getWalletAddress() {
      return wallet;
    },

    async connect() {
      wallet = MOCK_WALLET;
      return wallet;
    },

    async disconnect() {
      wallet = null;
    },

    async getProtocol(): Promise<ProtocolView> {
      return {
        admin: ADMIN,
        feeTreasury: FEE_TREASURY,
        feeBps: 25,
        paused: false,
        totalVaults: BigInt(vaults.length),
      };
    },

    async getVaults(): Promise<VaultView[]> {
      return vaults.map((v) => toVaultView(v));
    },

    async getStreams(vaultAddress: string): Promise<StreamView[]> {
      return streams
        .filter((s) => s.vault === vaultAddress)
        .map((s) => toStreamView(s))
        .sort((a, b) => {
          const order: Record<StreamState, number> = {
            pending: 0,
            active: 1,
            completed: 2,
            cancelled: 3,
          };
          if (order[a.state] !== order[b.state]) return order[a.state] - order[b.state];
          return Number(a.startTs - b.startTs);
        });
    },

    async getAllowlist(vaultAddress: string): Promise<string[]> {
      const vault = vaults.find((v) => v.address === vaultAddress);
      return vault ? Array.from(vault.allowlist).sort() : [];
    },

    async createVault(policy, guardian, mint) {
      requireWallet();
      addrSeq.n += 1;
      const address = pseudoAddress("Vau1t", addrSeq.n);
      vaults.push({
        address,
        authority: wallet ?? ADMIN,
        guardian,
        mint,
        tokenAccount: pseudoAddress("Tok3n", addrSeq.n),
        totalDeposited: 0n,
        totalStreamed: 0n,
        paused: false,
        frozen: false,
        epochStart: now(),
        epochSpent: 0n,
        policy: { ...policy },
        allowlist: new Set<string>(),
      });
      return address;
    },

    async updatePolicy(vaultAddress, policy) {
      requireWallet();
      const vault = mutateVault(vaultAddress);
      vault.policy = { ...policy };
    },

    async setGuardian(vaultAddress, guardian) {
      requireWallet();
      const vault = mutateVault(vaultAddress);
      if (!guardian.trim()) throw new Error("Guardian address is required.");
      vault.guardian = guardian.trim();
    },

    async setPaused(vaultAddress, paused) {
      requireWallet();
      // Pausing is a wind-down: it is deliberately allowed even while frozen.
      requireVault(vaultAddress).paused = paused;
    },

    async setFrozen(vaultAddress, frozen) {
      requireWallet();
      requireVault(vaultAddress).frozen = frozen;
    },

    async fundVault(vaultAddress, amount) {
      requireWallet();
      if (amount <= 0n) throw new Error("Deposit amount must be greater than zero.");
      const vault = requireVault(vaultAddress);
      vault.totalDeposited += amount;
    },

    async withdrawUnallocated(vaultAddress, amount) {
      requireWallet();
      if (amount <= 0n) throw new Error("Withdrawal amount must be greater than zero.");
      const vault = mutateVault(vaultAddress);
      const view = toVaultView(vault);
      if (amount > view.available) throw new Error("Amount exceeds the unallocated balance.");
      vault.totalDeposited -= amount;
    },

    async setRecipientAllowed(vaultAddress, recipient, allowed) {
      requireWallet();
      const vault = mutateVault(vaultAddress);
      if (allowed) vault.allowlist.add(recipient);
      else vault.allowlist.delete(recipient);
    },

    async createStream(args) {
      requireWallet();
      const vault = mutateVault(args.vault);
      if (vault.paused) throw new Error("Vault is winding down; new streams are disabled.");
      tick(vault);
      validatePolicy(vault, args);

      addrSeq.n += 1;
      const timelock = vault.policy.timelockSeconds;
      const address = pseudoAddress("Str3am", addrSeq.n);
      streams.push({
        address,
        vault: args.vault,
        recipient: args.recipient,
        totalAmount: args.totalAmount,
        withdrawn: 0n,
        startTs: args.startTs,
        cliffTs: args.cliffTs,
        endTs: args.endTs,
        executableAt: now() + timelock,
        cancellable: args.cancellable,
        cancelled: false,
        state: timelock > 0n ? "pending" : "active",
      });
      return address;
    },

    async activateStream(address) {
      requireWallet();
      const stream = requireStream(address);
      const vault = requireVault(stream.vault);
      if (vault.frozen) throw new Error("Vault is frozen by the guardian.");
      if (stream.cancelled) throw new Error("Stream was cancelled.");
      if (stream.state !== "pending") throw new Error("Stream is already active.");
      if (now() < stream.executableAt) throw new Error("Timelock has not elapsed yet.");
      stream.state = "active";
    },

    async withdrawStream(address) {
      requireWallet();
      const stream = requireStream(address);
      const vault = requireVault(stream.vault);
      if (stream.state === "pending") throw new Error("Stream is still in its timelock window.");
      if (stream.cancelled && stream.withdrawn >= stream.totalAmount)
        throw new Error("Nothing left to withdraw.");
      const vested = computeVested(stream, now());
      const claimable = maxBig(0n, vested - stream.withdrawn);
      if (claimable === 0n) throw new Error("Nothing has vested yet.");
      stream.withdrawn += claimable;
      vault.totalStreamed += claimable;
      vault.epochSpent += claimable;
    },

    async cancelStream(address) {
      requireWallet();
      const stream = requireStream(address);
      if (!stream.cancellable) throw new Error("Stream is not cancellable.");
      if (stream.cancelled) throw new Error("Stream is already cancelled.");
      if (stream.state === "completed") throw new Error("Completed streams cannot be cancelled.");
      stream.cancelled = true;
      stream.cancelledAt = now();
      stream.state = "cancelled";
    },

    async closeStream(address) {
      requireWallet();
      const stream = requireStream(address);
      const vested = computeVested(stream, now());
      if (!stream.cancelled && stream.state !== "completed" && now() < stream.endTs)
        throw new Error("Only completed or cancelled streams can be closed.");
      if (stream.withdrawn < vested) throw new Error("Recipient must withdraw vested funds first.");
      const index = streams.indexOf(stream);
      if (index >= 0) streams.splice(index, 1);
    },

    async transferStream(address, newRecipient) {
      requireWallet();
      const stream = requireStream(address);
      if (stream.cancelled || stream.state === "completed")
        throw new Error("Only live streams can be transferred.");
      if (!newRecipient.trim()) throw new Error("New recipient is required.");
      stream.recipient = newRecipient.trim();
    },
  };

  return adapter;
}
