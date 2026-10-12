// SPDX-License-Identifier: MIT
/**
 * Bulkhead — on-chain integration suite.
 *
 * ## Why bankrun and not `solana-test-validator`
 *
 * Almost every guarantee this program makes is *time-dependent*: a stream is
 * `Pending` until its timelock elapses, a cliff gates accrual, vesting is a
 * function of wall-clock time, and a cancellation freezes whatever had accrued
 * at that instant. Testing those against a live validator means either sleeping
 * in real time (slow, flaky) or reaching into the `Clock` sysvar, which a
 * stock validator will not let you do.
 *
 * `bankrun` runs the program in-process and exposes `context.setClock()`, so a
 * three-week timelock can be tested in microseconds and every timestamp in the
 * suite is exact rather than approximate.
 *
 * ## Running
 *
 *   anchor build          # produces target/deploy/bulkhead.so
 *   npm test              # runs this file
 *
 * `startAnchor` loads the program from `target/deploy`, so the build must have
 * happened at least once.
 *
 * ## Scope
 *
 * This file tests the *authorisation and lifecycle* behaviour: who may call
 * what, which state transitions are legal, and how the vault's accounting
 * responds. The arithmetic itself is covered twice over — by the Rust unit
 * tests in `programs/bulkhead/src/math.rs` and by the independent
 * reimplementation in `scripts/verify-math.mjs` — so it is only spot-checked
 * here.
 */

import { expect } from "chai";
import { AnchorError, BN, Program } from "@coral-xyz/anchor";
import { startAnchor, BankrunProvider } from "anchor-bankrun";
import { Clock, ProgramTestContext } from "solana-bankrun";
import {
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createMint,
  getAccount,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";

import type { Bulkhead } from "../target/types/bulkhead";

// ---------------------------------------------------------------------------
// Layout constants — mirrored from programs/bulkhead/src/constants.rs
// ---------------------------------------------------------------------------

const PROTOCOL_SEED = Buffer.from("protocol");
const VAULT_SEED = Buffer.from("vault");
const VAULT_TOKENS_SEED = Buffer.from("vault_tokens");
const STREAM_SEED = Buffer.from("stream");
const ALLOWANCE_SEED = Buffer.from("allowance");

const MIN_STREAM_DURATION = 60;
const MAX_FEE_BPS = 100;
const MAX_TIMELOCK_SECONDS = 30 * 24 * 60 * 60;

const DECIMALS = 6;
const ONE = 10 ** DECIMALS;

/** A structurally valid policy with every cap switched off. */
const OPEN_POLICY = {
  maxStreamAmount: new BN(0),
  maxTotalCommitment: new BN(0),
  minStreamDuration: new BN(0),
  maxStreamDuration: new BN(0),
  perEpochCap: new BN(0),
  epochSeconds: new BN(0),
  timelockSeconds: new BN(0),
  requireAllowlist: false,
};

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

let context: ProgramTestContext;
let provider: BankrunProvider;
let program: Program<Bulkhead>;
let configPda: PublicKey;
let mint: PublicKey;
let treasury: Keypair;

/** Advance the on-chain clock. Instant, and exact. */
async function setUnixTime(unixTime: number): Promise<void> {
  const clock = await context.banksClient.getClock();
  context.setClock(
    new Clock(
      clock.slot,
      clock.epochStartTimestamp,
      clock.epoch,
      clock.leaderScheduleEpoch,
      BigInt(unixTime),
    ),
  );
}

async function now(): Promise<number> {
  const clock = await context.banksClient.getClock();
  return Number(clock.unixTimestamp);
}

/** Fund a fresh keypair from the provider wallet. */
async function fund(pubkey: PublicKey, sol = 10): Promise<void> {
  const tx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: provider.wallet.publicKey,
      toPubkey: pubkey,
      lamports: sol * LAMPORTS_PER_SOL,
    }),
  );
  await provider.sendAndConfirm(tx);
}

async function balances(): Promise<void> {
  await provider.connection.getLatestBlockhash();
}

function vaultPda(creator: PublicKey, mintKey: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [VAULT_SEED, creator.toBuffer(), mintKey.toBuffer()],
    program.programId,
  )[0];
}

function vaultTokensPda(vault: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [VAULT_TOKENS_SEED, vault.toBuffer()],
    program.programId,
  )[0];
}

function streamPda(vault: PublicKey, index: number | BN): PublicKey {
  const idx = BN.isBN(index) ? index : new BN(index);
  return PublicKey.findProgramAddressSync(
    [STREAM_SEED, vault.toBuffer(), idx.toArrayLike(Buffer, "le", 8)],
    program.programId,
  )[0];
}

function allowancePda(vault: PublicKey, recipient: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [ALLOWANCE_SEED, vault.toBuffer(), recipient.toBuffer()],
    program.programId,
  )[0];
}

/**
 * Assert that a transaction fails with a specific Bulkhead error code.
 *
 * Matching on the *named* code rather than on a message string means a
 * regression that changes which check fires shows up as a test failure instead
 * of silently passing because two errors share a substring.
 */
async function expectError(
  promise: Promise<unknown>,
  code: string,
  label?: string,
): Promise<void> {
  try {
    await promise;
  } catch (e) {
    const err = e as AnchorError;
    const actual = err.error?.errorCode?.code;
    expect(
      actual,
      `${label ?? "transaction"} should have failed with ${code}, but failed with ${actual ?? String(e)}`,
    ).to.equal(code);
    return;
  }
  expect.fail(`${label ?? "transaction"} should have failed with ${code}, but it succeeded`);
}

/** Snapshot of a vault, typed loosely so the test reads as documentation. */
async function vaultState(vault: PublicKey) {
  return program.account.vault.fetch(vault);
}

async function streamState(stream: PublicKey) {
  return program.account.stream.fetch(stream);
}

/** Everything the suite needs for one independent vault scenario. */
async function makeVault(options: {
  policy?: Record<string, unknown>;
  guardian?: PublicKey;
  funded?: number;
  requireAllowlist?: boolean;
}) {
  const creator = Keypair.generate();
  await fund(creator.publicKey);

  const policy = { ...OPEN_POLICY, ...(options.policy ?? {}) };
  const guardian = options.guardian ?? Keypair.generate().publicKey;
  const vault = vaultPda(creator.publicKey, mint);
  const vaultToken = vaultTokensPda(vault);

  await program.methods
    .createVault(policy as never, guardian)
    .accountsPartial({
      authority: creator.publicKey,
      config: configPda,
      mint,
      vault,
      vaultTokenAccount: vaultToken,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers([creator])
    .rpc();

  if (options.funded) {
    const source = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      provider.wallet.payer,
      mint,
      provider.wallet.publicKey,
    );
    await program.methods
      .fundVault(new BN(options.funded * ONE), new BN(0))
      .accountsPartial({
        funder: provider.wallet.publicKey,
        config: configPda,
        creator: creator.publicKey,
        mint,
        vault,
        vaultTokenAccount: vaultToken,
        funderTokenAccount: source.address,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
  }

  return { creator, guardian, vault, vaultToken, policy };
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe("bulkhead", () => {
  before(async () => {
    context = await startAnchor(".", [], []);
    provider = new BankrunProvider(context);
    program = new Program<Bulkhead>(
      require("../target/idl/bulkhead.json"),
      provider,
    );

    [configPda] = PublicKey.findProgramAddressSync([PROTOCOL_SEED], program.programId);

    // Pin the clock so every timestamp in the suite is a round number.
    await setUnixTime(1_700_000_000);

    mint = await createMint(
      provider.connection,
      provider.wallet.payer,
      provider.wallet.publicKey,
      null,
      DECIMALS,
    );

    const source = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      provider.wallet.payer,
      mint,
      provider.wallet.publicKey,
    );
    // 10 million tokens of headroom for the whole suite.
    await mintTo(
      provider.connection,
      provider.wallet.payer,
      mint,
      source.address,
      provider.wallet.publicKey,
      10_000_000 * ONE,
    );

    treasury = Keypair.generate();
    await fund(treasury.publicKey, 1);

    await program.methods
      .initializeProtocol(0, treasury.publicKey)
      .accountsPartial({
        admin: provider.wallet.publicKey,
        config: configPda,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
  });

  // =========================================================== protocol

  describe("protocol", () => {
    it("initialises with the deployer as admin and the configured treasury", async () => {
      const cfg = await program.account.protocolConfig.fetch(configPda);
      expect(cfg.admin.toBase58()).to.equal(provider.wallet.publicKey.toBase58());
      expect(cfg.feeTreasury.toBase58()).to.equal(treasury.publicKey.toBase58());
      expect(cfg.feeBps).to.equal(0);
      expect(cfg.paused).to.equal(false);
    });

    it("cannot be initialised twice", async () => {
      // `init` on an existing PDA must fail; this is the whole reason the
      // config address is a singleton.
      await expectError(
        program.methods
          .initializeProtocol(0, treasury.publicKey)
          .accountsPartial({
            admin: provider.wallet.publicKey,
            config: configPda,
            systemProgram: SystemProgram.programId,
          })
          .rpc(),
        "AccountAlreadyInUse",
      );
    });

    it("rejects a fee above the hard maximum", async () => {
      await expectError(
        program.methods
          .updateProtocolFee(MAX_FEE_BPS + 1)
          .accountsPartial({ admin: provider.wallet.publicKey, config: configPda })
          .rpc(),
        "FeeTooHigh",
      );
    });

    it("accepts a fee at exactly the hard maximum", async () => {
      await program.methods
        .updateProtocolFee(MAX_FEE_BPS)
        .accountsPartial({ admin: provider.wallet.publicKey, config: configPda })
        .rpc();
      expect((await program.account.protocolConfig.fetch(configPda)).feeBps).to.equal(
        MAX_FEE_BPS,
      );
      await program.methods
        .updateProtocolFee(0)
        .accountsPartial({ admin: provider.wallet.publicKey, config: configPda })
        .rpc();
    });

    it("refuses protocol mutations from a non-admin", async () => {
      const stranger = Keypair.generate();
      await fund(stranger.publicKey);
      await expectError(
        program.methods
          .pauseProtocol(true)
          .accountsPartial({ admin: stranger.publicKey, config: configPda })
          .signers([stranger])
          .rpc(),
        "UnauthorizedAdmin",
      );
    });

    it("pauses and unpauses", async () => {
      await program.methods
        .pauseProtocol(true)
        .accountsPartial({ admin: provider.wallet.publicKey, config: configPda })
        .rpc();
      expect((await program.account.protocolConfig.fetch(configPda)).paused).to.equal(true);
      await program.methods
        .pauseProtocol(false)
        .accountsPartial({ admin: provider.wallet.publicKey, config: configPda })
        .rpc();
      expect((await program.account.protocolConfig.fetch(configPda)).paused).to.equal(false);
    });

    it("hands admin over in two steps, and only the nominee may finish", async () => {
      const next = Keypair.generate();
      await fund(next.publicKey);

      await program.methods
        .nominateAdmin(next.publicKey)
        .accountsPartial({ admin: provider.wallet.publicKey, config: configPda })
        .rpc();
      expect(
        (await program.account.protocolConfig.fetch(configPda)).pendingAdmin.toBase58(),
      ).to.equal(next.publicKey.toBase58());

      // The current admin cannot complete the handover for the nominee.
      await expectError(
        program.methods
          .acceptAdmin()
          .accountsPartial({
            pendingAdmin: provider.wallet.publicKey,
            config: configPda,
          })
          .rpc(),
        "NoPendingAdmin",
      );

      await program.methods
        .acceptAdmin()
        .accountsPartial({ pendingAdmin: next.publicKey, config: configPda })
        .signers([next])
        .rpc();

      expect((await program.account.protocolConfig.fetch(configPda)).admin.toBase58()).to.equal(
        next.publicKey.toBase58(),
      );
      // Hand it back so later tests have the original admin again.
      await program.methods
        .nominateAdmin(provider.wallet.publicKey)
        .accountsPartial({ admin: next.publicKey, config: configPda })
        .signers([next])
        .rpc();
      await program.methods
        .acceptAdmin()
        .accountsPartial({
          pendingAdmin: provider.wallet.publicKey,
          config: configPda,
        })
        .rpc();
    });
  });

  // ============================================================== vault

  describe("vault", () => {
    it("creates a vault plus a program-owned token account", async () => {
      const { creator, vault, vaultToken } = await makeVault({});
      const v = await vaultState(vault);

      expect(v.creator.toBase58()).to.equal(creator.publicKey.toBase58());
      expect(v.authority.toBase58()).to.equal(creator.publicKey.toBase58());
      expect(v.mint.toBase58()).to.equal(mint.toBase58());
      expect(v.tokenAccount.toBase58()).to.equal(vaultToken.toBase58());
      expect(v.outstanding.toNumber()).to.equal(0);
      expect(v.frozen).to.equal(false);

      // The token account must actually be owned by the token program and by
      // the vault PDA as its authority, not merely labelled that way in state.
      const tokenAccount = await getAccount(provider.connection, vaultToken);
      expect(tokenAccount.mint.toBase58()).to.equal(mint.toBase58());
      expect(tokenAccount.owner.toBase58()).to.equal(vault.toBase58());
    });

    it("rejects a vault for the same (creator, mint) twice", async () => {
      const { creator, vault, vaultToken } = await makeVault({});
      void vault;
      await expectError(
        program.methods
          .createVault(OPEN_POLICY as never, Keypair.generate().publicKey)
          .accountsPartial({
            authority: creator.publicKey,
            config: configPda,
            mint,
            vault,
            vaultTokenAccount: vaultToken,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([creator])
          .rpc(),
        "AccountAlreadyInUse",
      );
    });

    it("rejects a policy whose duration window is inverted", async () => {
      await expectError(
        program.methods
          .createVault(
            {
              ...OPEN_POLICY,
              minStreamDuration: new BN(5000),
              maxStreamDuration: new BN(100),
            } as never,
            Keypair.generate().publicKey,
          )
          .accountsPartial({
            authority: provider.wallet.publicKey,
            config: configPda,
            mint,
            vault: vaultPda(provider.wallet.publicKey, mint),
            vaultTokenAccount: vaultTokensPda(vaultPda(provider.wallet.publicKey, mint)),
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .rpc(),
        "InvalidDurationRange",
      );
    });

    it("rejects a timelock above the protocol maximum", async () => {
      await expectError(
        program.methods
          .createVault(
            { ...OPEN_POLICY, timelockSeconds: new BN(MAX_TIMELOCK_SECONDS + 1) } as never,
            Keypair.generate().publicKey,
          )
          .accountsPartial({
            authority: provider.wallet.publicKey,
            config: configPda,
            mint,
            vault: vaultPda(provider.wallet.publicKey, mint),
            vaultTokenAccount: vaultTokensPda(vaultPda(provider.wallet.publicKey, mint)),
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .rpc(),
        "TimelockTooLong",
      );
    });

    it("rejects the default pubkey as guardian", async () => {
      await expectError(
        program.methods
          .createVault(OPEN_POLICY as never, PublicKey.default)
          .accountsPartial({
            authority: provider.wallet.publicKey,
            config: configPda,
            mint,
            vault: vaultPda(provider.wallet.publicKey, mint),
            vaultTokenAccount: vaultTokensPda(vaultPda(provider.wallet.publicKey, mint)),
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .rpc(),
        "InvalidGuardian",
      );
    });

    it("funds the vault and credits the measured balance delta", async () => {
      const { vault, vaultToken } = await makeVault({});
      const before = (await vaultState(vault)).totalDeposited.toNumber();
      await balances();

      const source = await getOrCreateAssociatedTokenAccount(
        provider.connection,
        provider.wallet.payer,
        mint,
        provider.wallet.publicKey,
      );
      await program.methods
        .fundVault(new BN(500 * ONE), new BN(500 * ONE))
        .accountsPartial({
          funder: provider.wallet.publicKey,
          config: configPda,
          creator: (await vaultState(vault)).creator,
          mint,
          vault,
          vaultTokenAccount: vaultToken,
          funderTokenAccount: source.address,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();

      const after = await vaultState(vault);
      expect(after.totalDeposited.toNumber() - before).to.equal(500 * ONE);
      expect((await getAccount(provider.connection, vaultToken)).amount.toString()).to.equal(
        String(500 * ONE),
      );
    });

    it("refuses a deposit that would violate the caller's slippage bound", async () => {
      const { vault, vaultToken, creator } = await makeVault({});
      const source = await getOrCreateAssociatedTokenAccount(
        provider.connection,
        provider.wallet.payer,
        mint,
        provider.wallet.publicKey,
      );
      await expectError(
        program.methods
          .fundVault(new BN(10 * ONE), new BN(11 * ONE))
          .accountsPartial({
            funder: provider.wallet.publicKey,
            config: configPda,
            creator: creator.publicKey,
            mint,
            vault,
            vaultTokenAccount: vaultToken,
            funderTokenAccount: source.address,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .rpc(),
        "SlippageExceeded",
      );
    });

    it("cannot withdraw uncommitted funds that are already committed to a stream", async () => {
      const { vault, vaultToken, creator, guardian } = await makeVault({ funded: 1000 });
      const recipient = Keypair.generate();
      const t = await now();

      await program.methods
        .createStream(new BN(0), new BN(800 * ONE), new BN(t), new BN(t), new BN(t + 30 * 86400), true)
        .accountsPartial({
          authority: creator.publicKey,
          config: configPda,
          creator: creator.publicKey,
          mint,
          vault,
          vaultTokenAccount: vaultToken,
          recipient: recipient.publicKey,
          stream: streamPda(vault, 0),
          allowance: null,
          feeTreasuryTokenAccount: null,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([creator])
        .rpc();

      expect((await vaultState(vault)).outstanding.toNumber()).to.equal(800 * ONE);

      // 200 is free; 300 is not enough, because 800 is spoken for. Withdrawing
      // the free 200 must succeed.
      await program.methods
        .withdrawUnallocated(new BN(300 * ONE))
        .accountsPartial({
          authority: creator.publicKey,
          config: configPda,
          creator: creator.publicKey,
          mint,
          vault,
          destination: (
            await getOrCreateAssociatedTokenAccount(
              provider.connection,
              provider.wallet.payer,
              mint,
              creator.publicKey,
            )
          ).address,
          vaultTokenAccount: vaultToken,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([creator])
        .rpc()
        .then(
          () => expect.fail("withdrawing committed funds should have failed"),
          (e: AnchorError) =>
            expect(e.error.errorCode.code).to.equal("InsufficientAvailable"),
        );

      const dest = await getOrCreateAssociatedTokenAccount(
        provider.connection,
        provider.wallet.payer,
        mint,
        creator.publicKey,
      );
      await program.methods
        .withdrawUnallocated(new BN(200 * ONE))
        .accountsPartial({
          authority: creator.publicKey,
          config: configPda,
          creator: creator.publicKey,
          mint,
          vault,
          destination: dest.address,
          vaultTokenAccount: vaultToken,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([creator])
        .rpc();

      expect((await getAccount(provider.connection, vaultToken)).amount.toString()).to.equal(
        String(800 * ONE),
      );
      expect((await vaultState(vault)).outstanding.toNumber()).to.equal(800 * ONE);
      void guardian;
    });
  });

  // ==================================================== authority rotation

  describe("authority rotation", () => {
    it("moves spending authority without moving the vault address", async () => {
      // This is the regression test for seeding the vault PDA on `creator`
      // rather than on `authority`. If the seed were ever switched to the
      // authority, the vault, its token account and its streams would all
      // relocate on handover and this test would fail loudly.
      const { creator, vault, vaultToken } = await makeVault({ funded: 100 });
      const successor = Keypair.generate();
      await fund(successor.publicKey);

      await program.methods
        .nominateAuthority(successor.publicKey)
        .accountsPartial({
          authority: creator.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
        })
        .signers([creator])
        .rpc();

      // Only the nominee can accept.
      await expectError(
        program.methods
          .acceptAuthority()
          .accountsPartial({
            pendingAuthority: creator.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
          })
          .signers([creator])
          .rpc(),
        "UnauthorizedAuthority",
      );

      await program.methods
        .acceptAuthority()
        .accountsPartial({
          pendingAuthority: successor.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
        })
        .signers([successor])
        .rpc();

      const v = await vaultState(vault);
      expect(v.authority.toBase58()).to.equal(successor.publicKey.toBase58());
      // `creator` is immutable and is what keeps the address stable.
      expect(v.creator.toBase58()).to.equal(creator.publicKey.toBase58());

      // The successor can now act, using the *same* vault address.
      await program.methods
        .setVaultPaused(true)
        .accountsPartial({
          authority: successor.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
        })
        .signers([successor])
        .rpc();
      expect((await vaultState(vault)).paused).to.equal(true);

      // The old authority cannot.
      await expectError(
        program.methods
          .setVaultPaused(false)
          .accountsPartial({
            authority: creator.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
          })
          .signers([creator])
          .rpc(),
        "UnauthorizedAuthority",
      );

      // And the token account is still where it was, still owned by the vault.
      expect((await getAccount(provider.connection, vaultToken)).owner.toBase58()).to.equal(
        vault.toBase58(),
      );
    });
  });

  // ============================================================ guardian

  describe("guardian", () => {
    it("freezes the vault and stops new commitments", async () => {
      const guardianKp = Keypair.generate();
      const { creator, vault, vaultToken } = await makeVault({
        funded: 100,
        guardian: guardianKp.publicKey,
      });

      await program.methods
        .guardianSetFrozen(true)
        .accountsPartial({
          guardian: guardianKp.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
        })
        .signers([guardianKp])
        .rpc();

      expect((await vaultState(vault)).frozen).to.equal(true);

      const t = await now();
      await expectError(
        program.methods
          .createStream(new BN(0), new BN(10 * ONE), new BN(t), new BN(t), new BN(t + 86400), true)
          .accountsPartial({
            authority: creator.publicKey,
            config: configPda,
            creator: creator.publicKey,
            mint,
            vault,
            vaultTokenAccount: vaultToken,
            recipient: Keypair.generate().publicKey,
            stream: streamPda(vault, 0),
            allowance: null,
            feeTreasuryTokenAccount: null,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([creator])
          .rpc(),
        "VaultFrozen",
      );

      // Discretionary outflow is blocked too.
      const dest = await getOrCreateAssociatedTokenAccount(
        provider.connection,
        provider.wallet.payer,
        mint,
        creator.publicKey,
      );
      await expectError(
        program.methods
          .withdrawUnallocated(new BN(1 * ONE))
          .accountsPartial({
            authority: creator.publicKey,
            config: configPda,
            creator: creator.publicKey,
            mint,
            vault,
            destination: dest.address,
            vaultTokenAccount: vaultToken,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([creator])
          .rpc(),
        "VaultFrozen",
      );
    });

    it("cannot be lifted by the authority — this is the whole containment property", async () => {
      const guardianKp = Keypair.generate();
      const { creator, vault } = await makeVault({
        funded: 100,
        guardian: guardianKp.publicKey,
      });

      await program.methods
        .guardianSetFrozen(true)
        .accountsPartial({
          guardian: guardianKp.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
        })
        .signers([guardianKp])
        .rpc();

      // Even a *compromised* authority key cannot release the brake. This is
      // what makes "freeze" a genuine containment rather than a suggestion.
      for (const ix of [
        program.methods
          .guardianSetFrozen(false)
          .accountsPartial({
            guardian: creator.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
          })
          .signers([creator])
          .rpc(),
        program.methods
          .updatePolicy(OPEN_POLICY as never)
          .accountsPartial({
            authority: creator.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
          })
          .signers([creator])
          .rpc(),
        program.methods
          .setGuardian(creator.publicKey)
          .accountsPartial({
            authority: creator.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
          })
          .signers([creator])
          .rpc(),
      ]) {
        await expectError(ix, "UnauthorizedGuardian");
      }
      expect((await vaultState(vault)).frozen).to.equal(true);

      // The guardian itself can release it.
      await program.methods
        .guardianSetFrozen(false)
        .accountsPartial({
          guardian: guardianKp.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
        })
        .signers([guardianKp])
        .rpc();
      expect((await vaultState(vault)).frozen).to.equal(false);
    });

    it("still lets a recipient withdraw funds that have already vested", async () => {
      // The critical safety property: containment must not become theft. Even
      // with the vault frozen, earned money moves to the recipient.
      const guardianKp = Keypair.generate();
      const { creator, vault, vaultToken } = await makeVault({
        funded: 1000,
        guardian: guardianKp.publicKey,
      });

      const recipientKp = Keypair.generate();
      const recipientAta = (
        await getOrCreateAssociatedTokenAccount(
          provider.connection,
          provider.wallet.payer,
          mint,
          recipientKp.publicKey,
        )
      ).address;

      const t = await now();
      // A 10-day stream starting now, no cliff.
      await program.methods
        .createStream(new BN(0), new BN(1000 * ONE), new BN(t), new BN(t), new BN(t + 10 * 86400), true)
        .accountsPartial({
          authority: creator.publicKey,
          config: configPda,
          creator: creator.publicKey,
          mint,
          vault,
          vaultTokenAccount: vaultToken,
          recipient: recipientKp.publicKey,
          stream: streamPda(vault, 0),
          allowance: null,
          feeTreasuryTokenAccount: null,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([creator])
        .rpc();

      // Freeze the vault, then let 5 of the 10 days elapse.
      await program.methods
        .guardianSetFrozen(true)
        .accountsPartial({
          guardian: guardianKp.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
        })
        .signers([guardianKp])
        .rpc();
      await setUnixTime(t + 5 * 86400);

      await program.methods
        .withdrawStream(new BN(0))
        .accountsPartial({
          recipient: recipientKp.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
          stream: streamPda(vault, 0),
          vaultTokenAccount: vaultToken,
          recipientTokenAccount: recipientAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([recipientKp])
        .rpc();

      const withdrawn = (await streamState(streamPda(vault, 0))).withdrawn.toNumber();
      // Exactly half of 1000 has accrued at the halfway point.
      expect(withdrawn).to.equal(500 * ONE);
      expect(
        (await getAccount(provider.connection, recipientAta)).amount.toString(),
      ).to.equal(String(500 * ONE));
    });
  });

  // ============================================================= streams

  describe("streams", () => {
    it("enforces dense, monotonic indices", async () => {
      const { creator, vault, vaultToken } = await makeVault({ funded: 100 });
      const t = await now();
      await expectError(
        program.methods
          .createStream(new BN(7), new BN(1 * ONE), new BN(t), new BN(t), new BN(t + 86400), true)
          .accountsPartial({
            authority: creator.publicKey,
            config: configPda,
            creator: creator.publicKey,
            mint,
            vault,
            vaultTokenAccount: vaultToken,
            recipient: Keypair.generate().publicKey,
            stream: streamPda(vault, 7),
            allowance: null,
            feeTreasuryTokenAccount: null,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([creator])
          .rpc(),
        "InvalidStreamIndex",
      );
    });

    it("refuses a commitment the vault cannot fund", async () => {
      const { creator, vault, vaultToken } = await makeVault({ funded: 10 });
      const t = await now();
      await expectError(
        program.methods
          .createStream(new BN(0), new BN(11 * ONE), new BN(t), new BN(t), new BN(t + 86400), true)
          .accountsPartial({
            authority: creator.publicKey,
            config: configPda,
            creator: creator.publicKey,
            mint,
            vault,
            vaultTokenAccount: vaultToken,
            recipient: Keypair.generate().publicKey,
            stream: streamPda(vault, 0),
            allowance: null,
            feeTreasuryTokenAccount: null,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([creator])
          .rpc(),
        "InsufficientAvailable",
      );
    });

    it("refuses a stream shorter than the effective minimum duration", async () => {
      const { creator, vault, vaultToken } = await makeVault({ funded: 100 });
      const t = await now();
      await expectError(
        program.methods
          .createStream(
            new BN(0),
            new BN(1 * ONE),
            new BN(t),
            new BN(t),
            new BN(t + MIN_STREAM_DURATION - 1),
            true,
          )
          .accountsPartial({
            authority: creator.publicKey,
            config: configPda,
            creator: creator.publicKey,
            mint,
            vault,
            vaultTokenAccount: vaultToken,
            recipient: Keypair.generate().publicKey,
            stream: streamPda(vault, 0),
            allowance: null,
            feeTreasuryTokenAccount: null,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([creator])
          .rpc(),
        "DurationTooShort",
      );
    });

    it("refuses a cliff outside the stream window", async () => {
      const { creator, vault, vaultToken } = await makeVault({ funded: 100 });
      const t = await now();
      await expectError(
        program.methods
          .createStream(
            new BN(0),
            new BN(1 * ONE),
            new BN(t),
            new BN(t + 100 * 86400),
            new BN(t + 86400),
            true,
          )
          .accountsPartial({
            authority: creator.publicKey,
            config: configPda,
            creator: creator.publicKey,
            mint,
            vault,
            vaultTokenAccount: vaultToken,
            recipient: Keypair.generate().publicKey,
            stream: streamPda(vault, 0),
            allowance: null,
            feeTreasuryTokenAccount: null,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([creator])
          .rpc(),
        "InvalidCliff",
      );
    });

    it("holds a stream Pending until its timelock elapses, pays nothing meanwhile, then activates permissionlessly", async () => {
      const timelock = 3600;
      const { creator, vault, vaultToken } = await makeVault({
        funded: 100,
        policy: { timelockSeconds: new BN(timelock) },
      });
      const t = await now();
      const stream = streamPda(vault, 0);

      const recipientKp = Keypair.generate();
      const recipientAta = (
        await getOrCreateAssociatedTokenAccount(
          provider.connection,
          provider.wallet.payer,
          mint,
          recipientKp.publicKey,
        )
      ).address;

      await program.methods
        .createStream(new BN(0), new BN(50 * ONE), new BN(t), new BN(t), new BN(t + 86400), true)
        .accountsPartial({
          authority: creator.publicKey,
          config: configPda,
          creator: creator.publicKey,
          mint,
          vault,
          vaultTokenAccount: vaultToken,
          recipient: recipientKp.publicKey,
          stream,
          allowance: null,
          feeTreasuryTokenAccount: null,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([creator])
        .rpc();

      let s = await streamState(stream);
      expect(s.status).to.deep.equal({ pending: {} });
      // A pending stream is committed but not earning.
      expect(s.executableAt.toNumber()).to.equal(t + timelock);
      expect((await vaultState(vault)).activeStreams.toNumber()).to.equal(0);

      // The requested start was clamped forward, so it can never pre-date the
      // moment the stream becomes executable.
      expect(s.startTs.toNumber()).to.equal(t + timelock);

      // Too early to activate.
      await expectError(
        program.methods
          .activateStream(new BN(0))
          .accountsPartial({
            payer: provider.wallet.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
            stream,
          })
          .rpc(),
        "TimelockActive",
      );

      // A pending stream pays nothing — not even to its own recipient, and even
      // though `withdraw_stream` consults no protocol state whatsoever.
      await expectError(
        program.methods
          .withdrawStream(new BN(0))
          .accountsPartial({
            recipient: recipientKp.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
            stream,
            vaultTokenAccount: vaultToken,
            recipientTokenAccount: recipientAta,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([recipientKp])
          .rpc(),
        "StreamNotActive",
      );

      // After the timelock, activation is permissionless and needs no
      // signature from the authority — a third party can unstick it.
      await setUnixTime(t + timelock + 1);
      const thirdParty = Keypair.generate();
      await fund(thirdParty.publicKey);
      await program.methods
        .activateStream(new BN(0))
        .accountsPartial({
          payer: thirdParty.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
          stream,
        })
        .signers([thirdParty])
        .rpc();

      s = await streamState(stream);
      expect(s.status).to.deep.equal({ active: {} });
      expect((await vaultState(vault)).activeStreams.toNumber()).to.equal(1);
    });

    it("vests linearly, pays the recipient, and completes at the end", async () => {
      const { creator, vault, vaultToken } = await makeVault({ funded: 1000 });
      const recipientKp = Keypair.generate();
      const recipientAta = (
        await getOrCreateAssociatedTokenAccount(
          provider.connection,
          provider.wallet.payer,
          mint,
          recipientKp.publicKey,
        )
      ).address;

      const t = await now();
      const duration = 10 * 86400;
      const stream = streamPda(vault, 0);
      const total = 1000 * ONE;

      await program.methods
        .createStream(new BN(0), new BN(total), new BN(t), new BN(t), new BN(t + duration), true)
        .accountsPartial({
          authority: creator.publicKey,
          config: configPda,
          creator: creator.publicKey,
          mint,
          vault,
          vaultTokenAccount: vaultToken,
          recipient: recipientKp.publicKey,
          stream,
          allowance: null,
          feeTreasuryTokenAccount: null,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([creator])
        .rpc();

      const claim = async () =>
        program.methods
          .withdrawStream(new BN(0))
          .accountsPartial({
            recipient: recipientKp.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
            stream,
            vaultTokenAccount: vaultToken,
            recipientTokenAccount: recipientAta,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([recipientKp])
          .rpc();

      // At 40% of the window, 40% has accrued.
      await setUnixTime(t + Math.floor(duration * 0.4));
      await claim();
      expect((await streamState(stream)).withdrawn.toNumber()).to.equal(total * 0.4);

      // Claiming twice with no time passing pays nothing the second time.
      await expectError(claim(), "NothingToWithdraw");

      // Only the recipient may claim.
      const stranger = Keypair.generate();
      await fund(stranger.publicKey);
      await expectError(
        program.methods
          .withdrawStream(new BN(0))
          .accountsPartial({
            recipient: stranger.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
            stream,
            vaultTokenAccount: vaultToken,
            recipientTokenAccount: recipientAta,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([stranger])
          .rpc(),
        "UnauthorizedRecipient",
      );

      // Past the end, the remainder is exactly the difference — not a dust
      // amount that could ever be stranded.
      await setUnixTime(t + duration + 1);
      await claim();
      const s = await streamState(stream);
      expect(s.withdrawn.toNumber()).to.equal(total);
      expect(s.status).to.deep.equal({ completed: {} });
      expect((await getAccount(provider.connection, recipientAta)).amount.toString()).to.equal(
        String(total),
      );

      // Outstanding is fully retired, and the vault's free balance is the rest.
      const v = await vaultState(vault);
      expect(v.outstanding.toNumber()).to.equal(0);
      expect(v.activeStreams.toNumber()).to.equal(0);
      expect(v.totalStreamed.toNumber()).to.equal(total);
    });

    it("cancels an active stream, leaving the vested part claimable", async () => {
      const { creator, vault, vaultToken } = await makeVault({ funded: 1000 });
      const recipientKp = Keypair.generate();
      const recipientAta = (
        await getOrCreateAssociatedTokenAccount(
          provider.connection,
          provider.wallet.payer,
          mint,
          recipientKp.publicKey,
        )
      ).address;

      const t = await now();
      const duration = 10 * 86400;
      const stream = streamPda(vault, 0);
      const total = 1000 * ONE;

      await program.methods
        .createStream(new BN(0), new BN(total), new BN(t), new BN(t), new BN(t + duration), true)
        .accountsPartial({
          authority: creator.publicKey,
          config: configPda,
          creator: creator.publicKey,
          mint,
          vault,
          vaultTokenAccount: vaultToken,
          recipient: recipientKp.publicKey,
          stream,
          allowance: null,
          feeTreasuryTokenAccount: null,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([creator])
        .rpc();

      await setUnixTime(t + duration / 2);

      await program.methods
        .cancelStream(new BN(0))
        .accountsPartial({
          authority: creator.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
          stream,
        })
        .signers([creator])
        .rpc();

      const s = await streamState(stream);
      expect(s.status).to.deep.equal({ cancelled: {} });
      // Half vested, half returned. The unvested half must go back to the
      // vault's free balance, not to the authority's pocket.
      expect(s.frozenVested.toNumber()).to.equal(total / 2);
      expect((await vaultState(vault)).outstanding.toNumber()).to.equal(total / 2);

      // The recipient claims what they earned, and nothing more.
      await program.methods
        .withdrawStream(new BN(0))
        .accountsPartial({
          recipient: recipientKp.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
          stream,
          vaultTokenAccount: vaultToken,
          recipientTokenAccount: recipientAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([recipientKp])
        .rpc();

      expect((await getAccount(provider.connection, recipientAta)).amount.toString()).to.equal(
        String(total / 2),
      );
      // Even at a far-future timestamp, a cancelled stream can never pay out
      // more than it had accrued when it was cancelled.
      await setUnixTime(t + duration * 10);
      await expectError(
        program.methods
          .withdrawStream(new BN(0))
          .accountsPartial({
            recipient: recipientKp.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
            stream,
            vaultTokenAccount: vaultToken,
            recipientTokenAccount: recipientAta,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([recipientKp])
          .rpc(),
        "NothingToWithdraw",
      );

      const v = await vaultState(vault);
      expect(v.outstanding.toNumber()).to.equal(0);

      // The returned half is genuinely free again: the creator can take it.
      const dest = await getOrCreateAssociatedTokenAccount(
        provider.connection,
        provider.wallet.payer,
        mint,
        creator.publicKey,
      );
      await program.methods
        .withdrawUnallocated(new BN(total / 2))
        .accountsPartial({
          authority: creator.publicKey,
          config: configPda,
          creator: creator.publicKey,
          mint,
          vault,
          destination: dest.address,
          vaultTokenAccount: vaultToken,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([creator])
        .rpc();
      expect((await getAccount(provider.connection, dest.address)).amount.toString()).to.equal(
        String(total / 2),
      );
    });

    it("refuses to cancel a stream marked non-cancellable", async () => {
      const { creator, vault, vaultToken } = await makeVault({ funded: 100 });
      const t = await now();
      await program.methods
        .createStream(new BN(0), new BN(10 * ONE), new BN(t), new BN(t), new BN(t + 86400), false)
        .accountsPartial({
          authority: creator.publicKey,
          config: configPda,
          creator: creator.publicKey,
          mint,
          vault,
          vaultTokenAccount: vaultToken,
          recipient: Keypair.generate().publicKey,
          stream: streamPda(vault, 0),
          allowance: null,
          feeTreasuryTokenAccount: null,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([creator])
        .rpc();

      await expectError(
        program.methods
          .cancelStream(new BN(0))
          .accountsPartial({
            authority: creator.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
            stream: streamPda(vault, 0),
          })
          .signers([creator])
          .rpc(),
        "StreamNotCancellable",
      );
    });

    it("only closes a stream that is fully settled, and returns rent to the creator", async () => {
      const { creator, vault, vaultToken } = await makeVault({ funded: 100 });
      const recipientKp = Keypair.generate();
      const recipientAta = (
        await getOrCreateAssociatedTokenAccount(
          provider.connection,
          provider.wallet.payer,
          mint,
          recipientKp.publicKey,
        )
      ).address;

      const t = await now();
      const stream = streamPda(vault, 0);
      const total = 100 * ONE;

      await program.methods
        .createStream(new BN(0), new BN(total), new BN(t), new BN(t), new BN(t + 86400), true)
        .accountsPartial({
          authority: creator.publicKey,
          config: configPda,
          creator: creator.publicKey,
          mint,
          vault,
          vaultTokenAccount: vaultToken,
          recipient: recipientKp.publicKey,
          stream,
          allowance: null,
          feeTreasuryTokenAccount: null,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([creator])
        .rpc();

      // Not settled yet.
      await expectError(
        program.methods
          .closeStream(new BN(0))
          .accountsPartial({
            caller: provider.wallet.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
            stream,
          })
          .rpc(),
        "StreamNotSettled",
      );

      await setUnixTime(t + 86400 + 1);
      await program.methods
        .withdrawStream(new BN(0))
        .accountsPartial({
          recipient: recipientKp.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
          stream,
          vaultTokenAccount: vaultToken,
          recipientTokenAccount: recipientAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([recipientKp])
        .rpc();

      const creatorBefore = await provider.connection.getBalance(creator.publicKey);

      // Closing is permissionless, and the rent is routed to the creator
      // regardless of who calls it.
      const anyone = Keypair.generate();
      await fund(anyone.publicKey);
      await program.methods
        .closeStream(new BN(0))
        .accountsPartial({
          caller: anyone.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
          stream,
        })
        .signers([anyone])
        .rpc();

      const creatorAfter = await provider.connection.getBalance(creator.publicKey);
      expect(creatorAfter).to.be.greaterThan(creatorBefore);
      // The account is gone.
      expect(await provider.connection.getAccountInfo(stream)).to.equal(null);
    });

    it("lets a recipient reassign a stream, but not a stranger", async () => {
      const { creator, vault, vaultToken } = await makeVault({ funded: 100 });
      const recipientKp = Keypair.generate();
      const heir = Keypair.generate();

      const t = await now();
      const stream = streamPda(vault, 0);

      await program.methods
        .createStream(new BN(0), new BN(10 * ONE), new BN(t), new BN(t), new BN(t + 86400), true)
        .accountsPartial({
          authority: creator.publicKey,
          config: configPda,
          creator: creator.publicKey,
          mint,
          vault,
          vaultTokenAccount: vaultToken,
          recipient: recipientKp.publicKey,
          stream,
          allowance: null,
          feeTreasuryTokenAccount: null,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([creator])
        .rpc();

      const stranger = Keypair.generate();
      await fund(stranger.publicKey);
      await expectError(
        program.methods
          .transferStream(new BN(0))
          .accountsPartial({
            recipient: stranger.publicKey,
            newRecipient: heir.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
            stream,
            allowance: null,
          })
          .signers([stranger])
          .rpc(),
        "UnauthorizedRecipient",
      );

      await program.methods
        .transferStream(new BN(0))
        .accountsPartial({
          recipient: recipientKp.publicKey,
          newRecipient: heir.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
          stream,
          allowance: null,
        })
        .signers([recipientKp])
        .rpc();

      expect((await streamState(stream)).recipient.toBase58()).to.equal(heir.publicKey.toBase58());
    });
  });

  // ========================================================== allow-list

  describe("allow-list", () => {
    it("gates stream creation when the policy requires it", async () => {
      const { creator, vault, vaultToken } = await makeVault({
        funded: 100,
        policy: { requireAllowlist: true },
      });
      const recipientKp = Keypair.generate();
      const t = await now();
      const allowance = allowancePda(vault, recipientKp.publicKey);

      const create = (withAllowance: boolean) =>
        program.methods
          .createStream(new BN(0), new BN(10 * ONE), new BN(t), new BN(t), new BN(t + 86400), true)
          .accountsPartial({
            authority: creator.publicKey,
            config: configPda,
            creator: creator.publicKey,
            mint,
            vault,
            vaultTokenAccount: vaultToken,
            recipient: recipientKp.publicKey,
            stream: streamPda(vault, 0),
            allowance: withAllowance ? allowance : null,
            feeTreasuryTokenAccount: null,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .signers([creator])
          .rpc();

      await expectError(create(false), "RecipientNotAllowed");

      await program.methods
        .addRecipient()
        .accountsPartial({
          authority: creator.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
          recipient: recipientKp.publicKey,
          allowance,
          systemProgram: SystemProgram.programId,
        })
        .signers([creator])
        .rpc();

      const a = await program.account.recipientAllowance.fetch(allowance);
      expect(a.vault.toBase58()).to.equal(vault.toBase58());
      expect(a.recipient.toBase58()).to.equal(recipientKp.publicKey.toBase58());

      await create(true);

      // Adding twice is a hard error, not a silent no-op.
      await expectError(
        program.methods
          .addRecipient()
          .accountsPartial({
            authority: creator.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
            recipient: recipientKp.publicKey,
            allowance,
            systemProgram: SystemProgram.programId,
          })
          .signers([creator])
          .rpc(),
        "AccountAlreadyInUse",
      );

      // Removing frees the slot and the account, and re-adding works. This is
      // the "close then re-init" path, which is easy to get wrong.
      await program.methods
        .removeRecipient()
        .accountsPartial({
          authority: creator.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
          recipient: recipientKp.publicKey,
          allowance,
        })
        .signers([creator])
        .rpc();
      expect(await provider.connection.getAccountInfo(allowance)).to.equal(null);

      await program.methods
        .addRecipient()
        .accountsPartial({
          authority: creator.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
          recipient: recipientKp.publicKey,
          allowance,
          systemProgram: SystemProgram.programId,
        })
        .signers([creator])
        .rpc();

      // Removing an allow-list entry must NOT touch a stream that already
      // exists: the list gates only new commitments.
      await program.methods
        .removeRecipient()
        .accountsPartial({
          authority: creator.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
          recipient: recipientKp.publicKey,
          allowance,
        })
        .signers([creator])
        .rpc();
      expect((await streamState(streamPda(vault, 0))).totalAmount.toNumber()).to.equal(10 * ONE);
    });

    it("blocks a transfer to a non-allow-listed address", async () => {
      const { creator, vault, vaultToken } = await makeVault({
        funded: 100,
        policy: { requireAllowlist: true },
      });
      const recipientKp = Keypair.generate();
      const outsider = Keypair.generate();
      const t = await now();

      await program.methods
        .addRecipient()
        .accountsPartial({
          authority: creator.publicKey,
          creator: creator.publicKey,
          mint,
          vault,
          recipient: recipientKp.publicKey,
          allowance: allowancePda(vault, recipientKp.publicKey),
          systemProgram: SystemProgram.programId,
        })
        .signers([creator])
        .rpc();

      await program.methods
        .createStream(new BN(0), new BN(10 * ONE), new BN(t), new BN(t), new BN(t + 86400), true)
        .accountsPartial({
          authority: creator.publicKey,
          config: configPda,
          creator: creator.publicKey,
          mint,
          vault,
          vaultTokenAccount: vaultToken,
          recipient: recipientKp.publicKey,
          stream: streamPda(vault, 0),
          allowance: allowancePda(vault, recipientKp.publicKey),
          feeTreasuryTokenAccount: null,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([creator])
        .rpc();

      await expectError(
        program.methods
          .transferStream(new BN(0))
          .accountsPartial({
            recipient: recipientKp.publicKey,
            newRecipient: outsider.publicKey,
            creator: creator.publicKey,
            mint,
            vault,
            stream: streamPda(vault, 0),
            allowance: null,
          })
          .signers([recipientKp])
          .rpc(),
        "RecipientNotAllowed",
      );
    });
  });
});
