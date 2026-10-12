//! Bulkhead — programmable streaming treasury vaults for Solana.
//!
//! ## The one-paragraph threat model
//!
//! A team's Solana treasury is normally either a single hot key (one leak is
//! total loss) or a multisig (safe, but it cannot express "pay this contributor
//! 500 USDC over 30 days"). Bulkhead separates *custody* from *spending
//! authority*: tokens sit in a program-owned vault, and the authority can only
//! create streams that are themselves bounded by a policy (per-stream cap,
//! per-epoch cap, commitment cap, recipient allow-list of arbitrary size, and a
//! timelock before any stream can start earning). If the authority key leaks,
//! the attacker inherits a vault that will not let them take anything
//! immediately: every new stream lands in `Pending` for at least
//! `policy.timelock_seconds`, during which the guardian — a key that can only
//! ever *stop* things — freezes the vault. Recipients can always withdraw what
//! they have already earned, so a compromised authority can grief but cannot
//! steal.
//!
//! ## Instruction layout
//!
//! * `protocol` — singleton configuration, admin handover, global pause.
//! * `vault`    — vault lifecycle, policy, deposits, allow-list, guardian brake.
//! * `stream`   — create / activate / withdraw / cancel / close / transfer.
//!
//! See `docs/` in the repository root for the architecture, the invariant list
//! and the pre-audit threat model.

#![allow(clippy::too_many_arguments)]

pub mod constants;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod math;
pub mod state;

use anchor_lang::prelude::*;

use crate::state::VaultPolicy;
use instructions::*;

declare_id!("A5AmddxUojiTuVVnCQxyQAqwHFt3NtnaFkYaVUZ71op1");

#[program]
pub mod bulkhead {
    use super::*;

    // ------------------------------------------------------------- protocol

    /// One-time protocol bootstrap. `fee_bps` is capped at `MAX_FEE_BPS`.
    pub fn initialize_protocol(
        ctx: Context<InitializeProtocol>,
        fee_bps: u16,
        fee_treasury: Pubkey,
    ) -> Result<()> {
        instructions::protocol::initialize_protocol(ctx, fee_bps, fee_treasury)
    }

    /// Update the protocol fee. Admin only.
    pub fn update_protocol_fee(ctx: Context<ProtocolAdmin>, fee_bps: u16) -> Result<()> {
        instructions::protocol::update_protocol_fee(ctx, fee_bps)
    }

    /// Update the fee treasury. Admin only.
    pub fn update_fee_treasury(ctx: Context<ProtocolAdmin>, fee_treasury: Pubkey) -> Result<()> {
        instructions::protocol::update_fee_treasury(ctx, fee_treasury)
    }

    /// Global kill switch. Admin only.
    pub fn pause_protocol(ctx: Context<ProtocolAdmin>, paused: bool) -> Result<()> {
        instructions::protocol::pause_protocol(ctx, paused)
    }

    /// Step 1 of 2 of an admin handover. Admin only.
    pub fn nominate_admin(ctx: Context<ProtocolAdmin>, new_admin: Pubkey) -> Result<()> {
        instructions::protocol::nominate_admin(ctx, new_admin)
    }

    /// Step 2 of 2 of an admin handover. Nominee only.
    pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
        instructions::protocol::accept_admin(ctx)
    }

    // ---------------------------------------------------------------- vault

    /// Create a vault for `mint` and its program-owned token account.
    pub fn create_vault(
        ctx: Context<CreateVault>,
        policy: VaultPolicy,
        guardian: Pubkey,
    ) -> Result<()> {
        instructions::vault::create_vault(ctx, policy, guardian)
    }

    /// Replace the vault policy. Authority only, blocked while frozen.
    pub fn update_policy(ctx: Context<UpdatePolicy>, policy: VaultPolicy) -> Result<()> {
        instructions::vault::update_policy(ctx, policy)
    }

    /// Replace the guardian. Authority only.
    pub fn set_guardian(ctx: Context<SetGuardian>, guardian: Pubkey) -> Result<()> {
        instructions::vault::set_guardian(ctx, guardian)
    }

    /// Step 1 of 2 of an authority handover. Authority only.
    pub fn nominate_authority(
        ctx: Context<NominateAuthority>,
        new_authority: Pubkey,
    ) -> Result<()> {
        instructions::vault::nominate_authority(ctx, new_authority)
    }

    /// Step 2 of 2 of an authority handover. Nominee only.
    pub fn accept_authority(ctx: Context<AcceptAuthority>) -> Result<()> {
        instructions::vault::accept_authority(ctx)
    }

    /// Authority wind-down switch. Blocks new commitments, never blocks exits.
    pub fn set_vault_paused(ctx: Context<SetVaultPaused>, paused: bool) -> Result<()> {
        instructions::vault::set_vault_paused(ctx, paused)
    }

    /// The emergency brake. Guardian only, in both directions.
    pub fn guardian_set_frozen(ctx: Context<GuardianSetFrozen>, frozen: bool) -> Result<()> {
        instructions::vault::guardian_set_frozen(ctx, frozen)
    }

    /// Deposit tokens. Accounting uses the measured balance delta.
    pub fn fund_vault(ctx: Context<FundVault>, amount: u64, min_received: u64) -> Result<()> {
        instructions::vault::fund_vault(ctx, amount, min_received)
    }

    /// Withdraw uncommitted tokens. Authority only.
    pub fn withdraw_unallocated(ctx: Context<WithdrawUnallocated>, amount: u64) -> Result<()> {
        instructions::vault::withdraw_unallocated(ctx, amount)
    }

    /// Add a recipient to the allow-list. Authority only. The recipient is an
    /// account, not an instruction argument: the account *is* the intent, which
    /// removes any possibility of the argument and the account disagreeing.
    pub fn add_recipient(ctx: Context<AddRecipient>) -> Result<()> {
        instructions::vault::add_recipient(ctx)
    }

    /// Remove a recipient from the allow-list. Authority only. Existing streams
    /// are unaffected; only *new* streams are gated.
    pub fn remove_recipient(ctx: Context<RemoveRecipient>) -> Result<()> {
        instructions::vault::remove_recipient(ctx)
    }

    // --------------------------------------------------------------- stream

    /// Create a stream at index `index`. Authority only.
    pub fn create_stream(
        ctx: Context<CreateStream>,
        index: u64,
        total_amount: u64,
        start_ts: i64,
        cliff_ts: i64,
        end_ts: i64,
        cancellable: bool,
    ) -> Result<()> {
        instructions::stream::create_stream(
            ctx,
            index,
            total_amount,
            start_ts,
            cliff_ts,
            end_ts,
            cancellable,
        )
    }

    /// Move a stream out of its timelock. Permissionless: it can only succeed
    /// once the timelock has genuinely elapsed.
    pub fn activate_stream(ctx: Context<ActivateStream>, index: u64) -> Result<()> {
        instructions::stream::activate_stream(ctx, index)
    }

    /// Claim accrued tokens. Recipient only. Deliberately reachable even when
    /// the protocol or the vault is paused and even while the vault is frozen.
    pub fn withdraw_stream(ctx: Context<WithdrawStream>, index: u64) -> Result<()> {
        instructions::stream::withdraw_stream(ctx, index)
    }

    /// Cancel a cancellable stream. Authority only. Vested stays claimable by
    /// the recipient, unvested returns to the vault.
    pub fn cancel_stream(ctx: Context<CancelStream>, index: u64) -> Result<()> {
        instructions::stream::cancel_stream(ctx, index)
    }

    /// Reclaim the stream account's rent once it is fully settled.
    pub fn close_stream(ctx: Context<CloseStream>, index: u64) -> Result<()> {
        instructions::stream::close_stream(ctx, index)
    }

    /// Reassign the beneficiary of a live stream. Recipient only, and re-gated
    /// by the allow-list when the vault enforces one.
    pub fn transfer_stream(ctx: Context<TransferStream>, index: u64) -> Result<()> {
        instructions::stream::transfer_stream(ctx, index)
    }
}
