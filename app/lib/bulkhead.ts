"use client";

/**
 * Bulkhead — public data layer.
 *
 * Everything the UI knows about the chain goes through this module. It exports
 * the exact view types, the `useBulkhead` hook and the pure `computeVested`
 * helper. The implementation is pluggable:
 *
 *   - `createMockAdapter()` — deterministic in-memory simulator (default here).
 *   - `createOnchainAdapter()` — TODO, backed by @coral-xyz/anchor, throws until
 *     wired to the deployed program.
 *
 * To go on-chain, return `createOnchainAdapter()` from `resolveAdapter()` below.
 * Nothing else in the app needs to change.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { createMockAdapter } from "./mock-adapter";

export { computeVested } from "./vesting";
export type { VestingStream } from "./vesting";

/* -------------------------------------------------------------------------- */
/* View types                                                                  */
/*                                                                            */
/* Derived from the on-chain account layouts, not identical to them. Each type */
/* drops fields the UI never reads and adds fields the chain does not store    */
/* because they are derived: `vested` and `claimable` on StreamView are        */
/* computed client-side from the schedule, exactly as the program computes     */
/* them, and are never trusted for anything but display.                       */
/* -------------------------------------------------------------------------- */

export type Cluster = "localnet" | "devnet" | "mainnet-beta";

export type PolicyView = {
  maxStreamAmount: bigint; // 0 = unlimited
  maxTotalCommitment: bigint; // 0 = unlimited
  minStreamDuration: bigint; // seconds, 0 = default
  maxStreamDuration: bigint; // seconds, 0 = default
  perEpochCap: bigint; // 0 = unlimited
  epochSeconds: bigint;
  requireAllowlist: boolean;
  timelockSeconds: bigint; // 0 = instant activation
};

export type VaultView = {
  address: string;
  authority: string;
  guardian: string;
  mint: string; // mint address
  mintDecimals: number;
  tokenAccount: string;
  available: bigint; // free funds
  outstanding: bigint; // committed to active streams
  totalDeposited: bigint; // lifetime
  totalStreamed: bigint; // lifetime
  streamCount: bigint;
  activeStreams: bigint;
  paused: boolean; // authority wind-down
  frozen: boolean; // guardian emergency freeze
  epochStart: bigint;
  epochSpent: bigint;
  policy: PolicyView;
};

export type StreamState = "pending" | "active" | "completed" | "cancelled";

export type StreamView = {
  address: string;
  vault: string;
  recipient: string;
  totalAmount: bigint;
  withdrawn: bigint;
  vested: bigint;
  claimable: bigint;
  startTs: bigint;
  cliffTs: bigint;
  endTs: bigint;
  executableAt: bigint; // for pending streams
  cancellable: boolean;
  cancelled: boolean;
  state: StreamState;
};

export type ProtocolView = {
  admin: string;
  feeTreasury: string;
  feeBps: number;
  paused: boolean;
  totalVaults: bigint;
};

export type CreateStreamArgs = {
  vault: string;
  recipient: string;
  totalAmount: bigint;
  startTs: bigint;
  cliffTs: bigint;
  endTs: bigint;
  cancellable: boolean;
};

/* -------------------------------------------------------------------------- */
/* Adapter contract                                                           */
/* -------------------------------------------------------------------------- */

export interface BulkheadAdapter {
  readonly cluster: Cluster;
  getWalletAddress(): Promise<string | null>;
  connect(): Promise<string>;
  disconnect(): Promise<void>;
  getProtocol(): Promise<ProtocolView>;
  getVaults(): Promise<VaultView[]>;
  getStreams(vault: string): Promise<StreamView[]>;
  getAllowlist(vault: string): Promise<string[]>;
  createVault(policy: PolicyView, guardian: string, mint: string): Promise<string>;
  updatePolicy(vault: string, policy: PolicyView): Promise<void>;
  setGuardian(vault: string, guardian: string): Promise<void>;
  setPaused(vault: string, paused: boolean): Promise<void>;
  setFrozen(vault: string, frozen: boolean): Promise<void>;
  fundVault(vault: string, amount: bigint): Promise<void>;
  withdrawUnallocated(vault: string, amount: bigint): Promise<void>;
  setRecipientAllowed(vault: string, recipient: string, allowed: boolean): Promise<void>;
  createStream(args: CreateStreamArgs): Promise<string>;
  activateStream(stream: string): Promise<void>;
  withdrawStream(stream: string): Promise<void>;
  cancelStream(stream: string): Promise<void>;
  closeStream(stream: string): Promise<void>;
  transferStream(stream: string, newRecipient: string): Promise<void>;
}

/**
 * TODO: real implementation. Wire this to the Anchor program:
 *
 *   const program = new Program<Bulkhead>(idl, programId, provider);
 *   // read  -> program.account.vault.fetchAll(...)
 *   // write -> program.methods.<ix>(...).accounts({...}).rpc()
 *
 * Requires an injected wallet + connection, which is why it is not enabled in
 * this build: the UI must run with no wallet and no RPC.
 */
export function createOnchainAdapter(): BulkheadAdapter {
  throw new Error("createOnchainAdapter: not implemented in this build");
}

/* -------------------------------------------------------------------------- */
/* Adapter resolution                                                         */
/* -------------------------------------------------------------------------- */

let singleton: BulkheadAdapter | null = null;

function resolveCluster(): Cluster {
  const raw = process.env.NEXT_PUBLIC_SOLANA_CLUSTER;
  if (raw === "localnet" || raw === "devnet" || raw === "mainnet-beta") return raw;
  return "devnet";
}

function resolveAdapter(): BulkheadAdapter {
  if (!singleton) singleton = createMockAdapter(resolveCluster());
  return singleton;
}

/* -------------------------------------------------------------------------- */
/* Role helper (used to gate guardian-only controls in the UI)                 */
/* -------------------------------------------------------------------------- */

export type ViewerRole = "authority" | "guardian" | "observer";

export function resolveRole(vault: VaultView | null, walletAddress: string | null): ViewerRole {
  if (!vault || !walletAddress) return "observer";
  if (vault.authority === walletAddress) return "authority";
  if (vault.guardian === walletAddress) return "guardian";
  return "observer";
}

export function useAllowlist(vault: string | null): {
  recipients: string[];
  loading: boolean;
  refresh(): Promise<void>;
} {
  const [recipients, setRecipients] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!vault) {
      setRecipients([]);
      return;
    }
    setLoading(true);
    try {
      setRecipients(await resolveAdapter().getAllowlist(vault));
    } finally {
      setLoading(false);
    }
  }, [vault]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { recipients, loading, refresh };
}

/* -------------------------------------------------------------------------- */
/* Hook                                                                       */
/* -------------------------------------------------------------------------- */

type HookState = {
  cluster: Cluster;
  connected: boolean;
  walletAddress: string | null;
  protocol: ProtocolView | null;
  vaults: VaultView[];
  loading: boolean;
  error: string | null;
};

function toMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "Unexpected error";
}

export function useBulkhead(): {
  cluster: Cluster;
  connected: boolean;
  walletAddress: string | null;
  protocol: ProtocolView | null;
  vaults: VaultView[];
  loading: boolean;
  error: string | null;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  refresh(): Promise<void>;
  createVault(p: PolicyView, guardian: string, mint: string): Promise<string>;
  updatePolicy(vault: string, p: PolicyView): Promise<void>;
  setGuardian(vault: string, guardian: string): Promise<void>;
  setPaused(vault: string, paused: boolean): Promise<void>;
  setFrozen(vault: string, frozen: boolean): Promise<void>;
  fundVault(vault: string, amount: bigint): Promise<void>;
  withdrawUnallocated(vault: string, amount: bigint): Promise<void>;
  setRecipientAllowed(vault: string, recipient: string, allowed: boolean): Promise<void>;
  createStream(a: CreateStreamArgs): Promise<string>;
  activateStream(stream: string): Promise<void>;
  withdrawStream(stream: string): Promise<void>;
  cancelStream(stream: string): Promise<void>;
  closeStream(stream: string): Promise<void>;
  transferStream(stream: string, newRecipient: string): Promise<void>;
  streams(vault: string): Promise<StreamView[]>;
} {
  const [state, setState] = useState<HookState>(() => ({
    cluster: resolveCluster(),
    connected: false,
    walletAddress: null,
    protocol: null,
    vaults: [],
    loading: true,
    error: null,
  }));

  const refresh = useCallback(async () => {
    const adapter = resolveAdapter();
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const [protocol, vaults, walletAddress] = await Promise.all([
        adapter.getProtocol(),
        adapter.getVaults(),
        adapter.getWalletAddress(),
      ]);
      setState((s) => ({
        ...s,
        protocol,
        vaults,
        walletAddress,
        connected: walletAddress !== null,
        loading: false,
      }));
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error: toMessage(error) }));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const connect = useCallback(async () => {
    const adapter = resolveAdapter();
    setState((s) => ({ ...s, error: null }));
    try {
      const address = await adapter.connect();
      setState((s) => ({ ...s, walletAddress: address, connected: true }));
      await refresh();
    } catch (error) {
      setState((s) => ({ ...s, error: toMessage(error) }));
    }
  }, [refresh]);

  const disconnect = useCallback(async () => {
    const adapter = resolveAdapter();
    try {
      await adapter.disconnect();
    } finally {
      setState((s) => ({ ...s, walletAddress: null, connected: false }));
      await refresh();
    }
  }, [refresh]);

  const run = useCallback(
    async <T,>(operation: (adapter: BulkheadAdapter) => Promise<T>): Promise<T> => {
      const adapter = resolveAdapter();
      setState((s) => ({ ...s, error: null }));
      try {
        const result = await operation(adapter);
        await refresh();
        return result;
      } catch (error) {
        setState((s) => ({ ...s, error: toMessage(error) }));
        throw error;
      }
    },
    [refresh],
  );

  const createVault = useCallback(
    (p: PolicyView, guardian: string, mint: string) => run((a) => a.createVault(p, guardian, mint)),
    [run],
  );
  const updatePolicy = useCallback(
    (vault: string, p: PolicyView) => run((a) => a.updatePolicy(vault, p)),
    [run],
  );
  const setGuardian = useCallback(
    (vault: string, guardian: string) => run((a) => a.setGuardian(vault, guardian)),
    [run],
  );
  const setPaused = useCallback(
    (vault: string, paused: boolean) => run((a) => a.setPaused(vault, paused)),
    [run],
  );
  const setFrozen = useCallback(
    (vault: string, frozen: boolean) => run((a) => a.setFrozen(vault, frozen)),
    [run],
  );
  const fundVault = useCallback(
    (vault: string, amount: bigint) => run((a) => a.fundVault(vault, amount)),
    [run],
  );
  const withdrawUnallocated = useCallback(
    (vault: string, amount: bigint) => run((a) => a.withdrawUnallocated(vault, amount)),
    [run],
  );
  const setRecipientAllowed = useCallback(
    (vault: string, recipient: string, allowed: boolean) =>
      run((a) => a.setRecipientAllowed(vault, recipient, allowed)),
    [run],
  );
  const createStream = useCallback((args: CreateStreamArgs) => run((a) => a.createStream(args)), [run]);
  const activateStream = useCallback((stream: string) => run((a) => a.activateStream(stream)), [run]);
  const withdrawStream = useCallback((stream: string) => run((a) => a.withdrawStream(stream)), [run]);
  const cancelStream = useCallback((stream: string) => run((a) => a.cancelStream(stream)), [run]);
  const closeStream = useCallback((stream: string) => run((a) => a.closeStream(stream)), [run]);
  const transferStream = useCallback(
    (stream: string, newRecipient: string) => run((a) => a.transferStream(stream, newRecipient)),
    [run],
  );
  const streams = useCallback((vault: string) => resolveAdapter().getStreams(vault), []);

  return useMemo(
    () => ({
      cluster: state.cluster,
      connected: state.connected,
      walletAddress: state.walletAddress,
      protocol: state.protocol,
      vaults: state.vaults,
      loading: state.loading,
      error: state.error,
      connect,
      disconnect,
      refresh,
      createVault,
      updatePolicy,
      setGuardian,
      setPaused,
      setFrozen,
      fundVault,
      withdrawUnallocated,
      setRecipientAllowed,
      createStream,
      activateStream,
      withdrawStream,
      cancelStream,
      closeStream,
      transferStream,
      streams,
    }),
    [
      state,
      connect,
      disconnect,
      refresh,
      createVault,
      updatePolicy,
      setGuardian,
      setPaused,
      setFrozen,
      fundVault,
      withdrawUnallocated,
      setRecipientAllowed,
      createStream,
      activateStream,
      withdrawStream,
      cancelStream,
      closeStream,
      transferStream,
      streams,
    ],
  );
}
