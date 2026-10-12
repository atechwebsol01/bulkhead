//! Stream lifecycle.
//!
//! ```text
//!                create_stream
//!                     |
//!         +-----------+-----------+
//!         |                       |
//!   (timelock > 0)          (timelock == 0)
//!         |                       |
//!      Pending ---------------- Active --> Completed
//!         |          activate      |      (withdrawn == lifetime_payout)
//!         |                        |
//!         +-------- cancel --------+   (only while `cancellable`)
//!                     |
//!                 Cancelled --> Completed
//! ```
//!
//! Two properties drive every decision in this file:
//!
//! 1. **Nothing an operator controls can stop a recipient reaching their
//!    vested funds.** `withdraw_stream` consults no pause flag, no freeze flag,
//!    and no authority; `activate_stream` — which a `Pending` stream needs
//!    before it can be withdrawn from at all — is likewise gated only on the
//!    clock. Together these make the "a compromised authority can grief but
//!    cannot steal" guarantee hold even in the worst case: the money still
//!    reaches the people it was promised to, and the operator's own brake
//!    cannot be turned into a weapon against them.
//! 2. **`Vault::outstanding` is decremented on exactly the paths that destroy a
//!    recipient's claim** — withdrawal and the unvested remainder at
//!    cancellation. Nothing else may touch it. `available = token_balance -
//!    outstanding` then stays correct by construction, and any drift is loud:
//!    the invariant test suite asserts `outstanding == Σ (total - withdrawn)`
//!    over every live stream at all times.
//!
//! Every stream instruction re-derives the stream PDA from
//! `[b"stream", vault, index.to_le_bytes()]`. `index` is passed as an
//! instruction argument rather than read from the stream's own fields, because
//! a seed that depended on the account's contents would be circular.

use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::constants::*;
use crate::errors::BulkheadError;
use crate::events::*;
use crate::math;
use crate::state::{ProtocolConfig, RecipientAllowance, Stream, StreamStatus, Vault};

// ================================================================ create

#[derive(Accounts)]
#[instruction(index: u64)]
pub struct CreateStream<'info> {
    /// Pays for the stream PDA and signs the policy change. Must be the vault
    /// authority (`has_one` on the vault below).
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(seeds = [PROTOCOL_SEED], bump)]
    pub config: Box<Account<'info, ProtocolConfig>>,

    /// CHECK: PDA seed component for `vault`. Immutable; recorded as
    /// `Vault::creator`.
    pub creator: UncheckedAccount<'info>,

    pub mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        mut,
        seeds = [VAULT_SEED, creator.key().as_ref(), mint.key().as_ref()],
        bump,
        has_one = authority @ BulkheadError::UnauthorizedAuthority,
        constraint = vault.mint == mint.key() @ BulkheadError::MintMismatch
    )]
    pub vault: Box<Account<'info, Vault>>,

    /// Needed because the protocol fee is paid out of this account at creation
    /// time. Also proves the vault is actually funded before a commitment is
    /// written down.
    #[account(
        mut,
        seeds = [VAULT_TOKENS_SEED, vault.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = vault
    )]
    pub vault_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    /// CHECK: the beneficiary. Only ever stored and used as a PDA seed
    /// component; never invoked, never used as an authority.
    pub recipient: UncheckedAccount<'info>,

    /// The stream itself. `index` comes from the instruction data, so the
    /// address is fully determined by inputs that already exist on chain.
    #[account(
        init,
        payer = authority,
        space = STREAM_SPACE,
        seeds = [STREAM_SEED, vault.key().as_ref(), &index.to_le_bytes()],
        bump
    )]
    pub stream: Box<Account<'info, Stream>>,

    /// Only required (and only meaningful) when `policy.require_allowlist` is
    /// true. Its *existence* is the permission; the handler checks the fields
    /// inside match the vault and the recipient.
    #[account(
        seeds = [ALLOWANCE_SEED, vault.key().as_ref(), recipient.key().as_ref()],
        bump
    )]
    pub allowance: Option<Box<Account<'info, RecipientAllowance>>>,

    /// Only required when the computed protocol fee is non-zero. Its owner must
    /// be `config.fee_treasury`; that is checked in the handler.
    #[account(mut)]
    pub fee_treasury_token_account: Option<Box<InterfaceAccount<'info, TokenAccount>>>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

pub fn create_stream(
    ctx: Context<CreateStream>,
    index: u64,
    total_amount: u64,
    start_ts: i64,
    cliff_ts: i64,
    end_ts: i64,
    cancellable: bool,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;

    // 1. The vault must be willing to take on new commitments. This is the only
    //    place `paused` and `frozen` are consulted for new money, and both fail
    //    closed.
    ctx.accounts
        .vault
        .accepts_commitments(ctx.accounts.config.paused)?;

    require!(total_amount > 0, BulkheadError::ZeroAmount);

    // 2. Indices must be dense and monotonic. Without this an authority could
    //    create a stream at index 2^63 and make `stream_count` lie about how
    //    many streams exist.
    require!(
        index == ctx.accounts.vault.stream_count,
        BulkheadError::InvalidStreamIndex
    );

    let policy = ctx.accounts.vault.policy;

    // 3. Per-stream cap.
    policy.check_stream_amount(total_amount)?;

    // 4. Schedule. The start is clamped forward to `executable_at` so that a
    //    freshly created stream can never begin with a back-dated accrual
    //    window. `duration` is then measured from the clamped start, not the
    //    requested start.
    let executable_at = now
        .checked_add(policy.timelock_seconds)
        .ok_or(BulkheadError::Overflow)?;
    let effective_start = math::clamp_start(start_ts, executable_at);
    require!(end_ts > effective_start, BulkheadError::InvalidSchedule);
    let duration = end_ts
        .checked_sub(effective_start)
        .ok_or(BulkheadError::InvalidSchedule)?;
    policy.check_duration(duration)?;
    require!(
        cliff_ts >= effective_start && cliff_ts <= end_ts,
        BulkheadError::InvalidCliff
    );

    // 5. Total-commitment cap, evaluated against the value the vault would hold
    //    *after* this stream, so the cap can never be stepped over.
    let new_outstanding = ctx
        .accounts
        .vault
        .outstanding
        .checked_add(total_amount)
        .ok_or(BulkheadError::Overflow)?;
    policy.check_commitment(new_outstanding)?;

    // 6. Per-epoch cap. Only meaningful when an epoch is configured.
    if policy.per_epoch_cap != 0 {
        let projected = ctx
            .accounts
            .vault
            .projected_epoch_spend(total_amount, now)?;
        require!(
            projected <= policy.per_epoch_cap,
            BulkheadError::EpochCapExceeded
        );
    }

    // 7. Funding. The vault must already hold the stream *plus* the protocol
    //    fee in free balance. Checking here (rather than at activation) means a
    //    commitment can never be written down against money that is not there.
    let fee = math::fee_amount(total_amount, ctx.accounts.config.fee_bps)?;
    let required = total_amount
        .checked_add(fee)
        .ok_or(BulkheadError::Overflow)?;
    let available = Vault::available_from(
        ctx.accounts.vault_token_account.amount,
        ctx.accounts.vault.outstanding,
    )?;
    require!(available >= required, BulkheadError::InsufficientAvailable);

    // 8. Allow-list gate.
    if policy.require_allowlist {
        let allowance = ctx
            .accounts
            .allowance
            .as_ref()
            .ok_or(BulkheadError::RecipientNotAllowed)?;
        require!(
            allowance.vault == ctx.accounts.vault.key()
                && allowance.recipient == ctx.accounts.recipient.key(),
            BulkheadError::RecipientNotAllowed
        );
    }

    let vault_key = ctx.accounts.vault.key();
    let recipient_key = ctx.accounts.recipient.key();
    let mint_key = ctx.accounts.mint.key();

    // 9. Pay the protocol fee out of the vault's free balance. Charged at
    //    creation, not at withdrawal, so a recipient's stream is never diluted
    //    by a fee they did not agree to.
    if fee > 0 {
        let treasury = ctx
            .accounts
            .fee_treasury_token_account
            .as_ref()
            .ok_or(BulkheadError::FeeTreasuryMismatch)?;
        require!(
            treasury.mint == mint_key && treasury.owner == ctx.accounts.config.fee_treasury,
            BulkheadError::FeeTreasuryMismatch
        );

        let bump = [ctx.bumps.vault_token_account];
        let seeds: &[&[u8]] = &[VAULT_TOKENS_SEED, vault_key.as_ref(), &bump[..]];
        let signer_seeds: &[&[&[u8]]] = &[seeds];

        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked {
                    from: ctx.accounts.vault_token_account.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: treasury.to_account_info(),
                    authority: ctx.accounts.vault.to_account_info(),
                },
                signer_seeds,
            ),
            fee,
            ctx.accounts.mint.decimals,
        )?;
    }

    // 10. Commit. `Pending` streams are not counted as active: `active_streams`
    //     must mean "currently earning", not "exists".
    let status = if executable_at > now {
        StreamStatus::Pending
    } else {
        StreamStatus::Active
    };

    {
        let vault = &mut ctx.accounts.vault;
        vault.stream_count = vault
            .stream_count
            .checked_add(1)
            .ok_or(BulkheadError::Overflow)?;
        vault.outstanding = new_outstanding;
        if policy.per_epoch_cap != 0 {
            vault.account_epoch_spend(total_amount, now)?;
        }
        if status == StreamStatus::Active {
            vault.active_streams = vault
                .active_streams
                .checked_add(1)
                .ok_or(BulkheadError::Overflow)?;
        }
    }

    let stream = &mut ctx.accounts.stream;
    stream.vault = vault_key;
    stream.recipient = recipient_key;
    stream.index = index;
    stream.total_amount = total_amount;
    stream.withdrawn = 0;
    stream.frozen_vested = 0;
    stream.start_ts = effective_start;
    stream.cliff_ts = cliff_ts;
    stream.end_ts = end_ts;
    stream.cancelled_at = 0;
    stream.executable_at = executable_at;
    stream.status = status;
    stream.cancellable = cancellable;

    emit!(StreamCreated {
        vault: vault_key,
        stream: stream.key(),
        index,
        recipient: recipient_key,
        total_amount,
        protocol_fee: fee,
        start_ts: effective_start,
        cliff_ts,
        end_ts,
        executable_at,
        cancellable,
        status,
    });

    Ok(())
}

// ============================================================== activate

/// Permissionless. Anyone may pay to move a stream out of its timelock once the
/// timelock has genuinely elapsed; nothing is gained by calling it early, and
/// nothing is lost by letting a third party call it.
///
/// Note the absence of `config` from this accounts struct. That is deliberate
/// and is explained at length in the handler — see the comment there.
#[derive(Accounts)]
#[instruction(index: u64)]
pub struct ActivateStream<'info> {
    pub payer: Signer<'info>,

    /// CHECK: PDA seed component for `vault`.
    pub creator: UncheckedAccount<'info>,

    pub mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        mut,
        seeds = [VAULT_SEED, creator.key().as_ref(), mint.key().as_ref()],
        bump,
        constraint = vault.mint == mint.key() @ BulkheadError::MintMismatch
    )]
    pub vault: Box<Account<'info, Vault>>,

    #[account(
        mut,
        seeds = [STREAM_SEED, vault.key().as_ref(), &index.to_le_bytes()],
        bump,
        has_one = vault @ BulkheadError::InvariantViolated
    )]
    pub stream: Box<Account<'info, Stream>>,
}

pub fn activate_stream(ctx: Context<ActivateStream>, index: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;

    // `index` is load-bearing for the address derivation above; re-asserting it
    // against the stored field turns an address mismatch into a named error
    // rather than an opaque constraint failure.
    require!(
        ctx.accounts.stream.index == index,
        BulkheadError::InvalidStreamIndex
    );

    // NOTE what is deliberately absent here: no `frozen` check and no
    // `paused` check. An earlier revision of this file gated activation on
    // `accepts_commitments`, on the theory that an emergency stop should halt
    // every state transition. That was wrong, for three reasons.
    //
    // 1. It loses nothing today and bricks funds tomorrow. While a stream is
    //    `Pending`, `Stream::vested_at` reports 0, so blocking activation costs
    //    the recipient nothing *for as long as the block lasts*: accrual is a
    //    function of wall-clock time, so the moment the stream is activated the
    //    recipient is paid for the entire elapsed window at once. The damage is
    //    a freeze that is never lifted — a lost guardian key, the accepted risk
    //    catalogued in docs/THREAT_MODEL.md. In that state an already-`Active`
    //    stream still pays its recipient, because `WithdrawStream` consults no
    //    protocol or vault flag. A `Pending` stream would be stranded forever,
    //    because activation is the only door to `withdraw_stream`. Money that
    //    survives one flavour of freeze and dies under another is a bug, not a
    //    policy.
    //
    // 2. It is inconsistent with the way money actually moves. `WithdrawStream`
    //    carries no `config` account at all, so a recipient can drain a vested,
    //    `Active` stream during a protocol pause or a vault freeze. Gating
    //    activation on flags that withdrawal ignores does not stop a payout; it
    //    makes the payout depend on whether someone happened to activate the
    //    stream a moment before the stop was applied.
    //
    // 3. Activation moves no funds. It flips a status byte. A kill switch that
    //    cannot prevent an outflow must not claim to, which is why
    //    `ProtocolConfig::paused` is documented as blocking *creation* and
    //    *discretionary outflow*, and not activation or withdrawal.
    //
    // What gates activation: the clock, and only the clock.
    require!(
        ctx.accounts.stream.is_pending(),
        BulkheadError::StreamNotPending
    );
    require!(
        now >= ctx.accounts.stream.executable_at,
        BulkheadError::TimelockActive
    );

    let vault_key = ctx.accounts.vault.key();
    let stream_key = ctx.accounts.stream.key();

    ctx.accounts.stream.status = StreamStatus::Active;
    let vault = &mut ctx.accounts.vault;
    vault.active_streams = vault
        .active_streams
        .checked_add(1)
        .ok_or(BulkheadError::Overflow)?;

    emit!(StreamActivated {
        vault: vault_key,
        stream: stream_key,
    });

    Ok(())
}

// ============================================================== withdraw

/// Claim accrued tokens.
///
/// Note what this accounts struct does **not** contain: the protocol config,
/// the vault's `paused` flag, the vault's `frozen` flag, or any authority. A
/// recipient's ability to claim what they have earned is deliberately
/// independent of every control the operator holds.
#[derive(Accounts)]
#[instruction(index: u64)]
pub struct WithdrawStream<'info> {
    #[account(mut)]
    pub recipient: Signer<'info>,

    /// CHECK: PDA seed component for `vault`.
    pub creator: UncheckedAccount<'info>,

    pub mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        mut,
        seeds = [VAULT_SEED, creator.key().as_ref(), mint.key().as_ref()],
        bump,
        constraint = vault.mint == mint.key() @ BulkheadError::MintMismatch
    )]
    pub vault: Box<Account<'info, Vault>>,

    #[account(
        mut,
        seeds = [STREAM_SEED, vault.key().as_ref(), &index.to_le_bytes()],
        bump,
        has_one = vault @ BulkheadError::InvariantViolated,
        constraint = stream.recipient == recipient.key() @ BulkheadError::UnauthorizedRecipient
    )]
    pub stream: Box<Account<'info, Stream>>,

    #[account(
        mut,
        seeds = [VAULT_TOKENS_SEED, vault.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = vault
    )]
    pub vault_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    /// Must be owned by the signer, so a stream can never be paid out to an
    /// address the recipient did not choose in this transaction.
    #[account(mut, token::mint = mint, token::authority = recipient)]
    pub recipient_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    pub token_program: Interface<'info, TokenInterface>,
}

pub fn withdraw_stream(ctx: Context<WithdrawStream>, index: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;

    require!(
        ctx.accounts.stream.index == index,
        BulkheadError::InvalidStreamIndex
    );

    let (claimable, lifetime, was_active) = {
        let stream = &ctx.accounts.stream;
        require!(
            stream.is_active() || stream.is_cancelled(),
            BulkheadError::StreamNotActive
        );

        // Single source of truth for accrual. For a cancelled stream this
        // returns the frozen amount; recomputing from `end_ts` would pay out
        // the entire `total_amount`.
        let vested = stream.vested_at(now)?;
        // `saturating_sub`, deliberately. A non-monotonic clock reading makes
        // `vested < withdrawn`, which is not corruption: it means there is
        // nothing new to claim, and the `claimable > 0` guard below converts it
        // into the correct named error. Reporting `InvariantViolated` here
        // would misdescribe a clock anomaly as an accounting bug.
        let claimable = vested.saturating_sub(stream.withdrawn);

        (claimable, stream.lifetime_payout(), stream.is_active())
    };
    require!(claimable > 0, BulkheadError::NothingToWithdraw);

    let vault_key = ctx.accounts.vault.key();
    let recipient_key = ctx.accounts.recipient.key();

    let bump = [ctx.bumps.vault_token_account];
    let seeds: &[&[u8]] = &[VAULT_TOKENS_SEED, vault_key.as_ref(), &bump[..]];
    let signer_seeds: &[&[&[u8]]] = &[seeds];

    token_interface::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            TransferChecked {
                from: ctx.accounts.vault_token_account.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.recipient_token_account.to_account_info(),
                authority: ctx.accounts.vault.to_account_info(),
            },
            signer_seeds,
        ),
        claimable,
        ctx.accounts.mint.decimals,
    )?;

    // Write state only after the transfer succeeds. Neither `stream` nor
    // `vault` is touched by the token CPI, so no `reload()` is needed here.
    let settled = {
        let stream = &mut ctx.accounts.stream;
        stream.withdrawn = stream
            .withdrawn
            .checked_add(claimable)
            .ok_or(BulkheadError::Overflow)?;
        if stream.withdrawn >= lifetime {
            stream.status = StreamStatus::Completed;
            true
        } else {
            false
        }
    };

    let vault = &mut ctx.accounts.vault;
    vault.outstanding = vault
        .outstanding
        .checked_sub(claimable)
        .ok_or(BulkheadError::InvariantViolated)?;
    vault.total_streamed = vault
        .total_streamed
        .checked_add(claimable)
        .ok_or(BulkheadError::Overflow)?;
    // Only an `Active` stream contributes to `active_streams`. A cancelled
    // stream was already removed from that count by `cancel_stream`, so
    // decrementing here too would double-count the departure.
    if settled && was_active {
        vault.active_streams = vault.active_streams.saturating_sub(1);
    }

    emit!(StreamWithdrawn {
        vault: vault_key,
        stream: ctx.accounts.stream.key(),
        recipient: recipient_key,
        amount: claimable,
        total_withdrawn: ctx.accounts.stream.withdrawn,
    });

    Ok(())
}

// =============================================================== cancel

#[derive(Accounts)]
#[instruction(index: u64)]
pub struct CancelStream<'info> {
    pub authority: Signer<'info>,

    /// CHECK: PDA seed component for `vault`.
    pub creator: UncheckedAccount<'info>,

    pub mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        mut,
        seeds = [VAULT_SEED, creator.key().as_ref(), mint.key().as_ref()],
        bump,
        has_one = authority @ BulkheadError::UnauthorizedAuthority,
        constraint = vault.mint == mint.key() @ BulkheadError::MintMismatch
    )]
    pub vault: Box<Account<'info, Vault>>,

    #[account(
        mut,
        seeds = [STREAM_SEED, vault.key().as_ref(), &index.to_le_bytes()],
        bump,
        has_one = vault @ BulkheadError::InvariantViolated
    )]
    pub stream: Box<Account<'info, Stream>>,
}

/// Stop a stream early.
///
/// The recipient keeps everything that has already accrued: `frozen_vested` is
/// snapshotted here, and `withdraw_stream` will pay it out on demand even
/// though the stream is no longer `Active`. Only the *unvested* remainder is
/// released back to the vault's free balance. This is what stops "cancel" from
/// being a rug-pull primitive that claws back work already done.
///
/// Blocked while frozen, so that the `pending -> cancelled` and
/// `active -> cancelled` edges cannot be taken during an incident. Cancelling
/// cannot be used to *take* tokens, but it does destroy a recipient's unvested
/// expectation, and a compromised authority key should not be able to do that
/// while the guardian's brake is applied.
pub fn cancel_stream(ctx: Context<CancelStream>, index: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;

    require!(
        ctx.accounts.stream.index == index,
        BulkheadError::InvalidStreamIndex
    );
    require!(!ctx.accounts.vault.frozen, BulkheadError::VaultFrozen);

    let (was_active, vested, unvested) = {
        let stream = &ctx.accounts.stream;
        // Excludes `Cancelled` (no double-cancel) and `Completed` (nothing to
        // return, and the account is about to be closable).
        require!(
            stream.is_pending() || stream.is_active(),
            BulkheadError::StreamNotActive
        );
        require!(stream.cancellable, BulkheadError::StreamNotCancellable);

        let was_active = stream.is_active();
        let accrued = if was_active {
            math::vested_amount(
                stream.total_amount,
                stream.start_ts,
                stream.cliff_ts,
                stream.end_ts,
                now,
            )?
        } else {
            // A `Pending` stream has never accrued anything.
            0
        };

        // Never freeze below what has already been paid out.
        //
        // `Clock::unix_timestamp` is *expected* to be monotonic, but the
        // invariant `withdrawn <= frozen_vested` must not *depend* on that
        // expectation: the timestamp is the stake-weighted median of recent
        // validator clocks, which does not strictly forbear moving backwards.
        // An unclamped `accrued` that came back smaller than `withdrawn` would
        // make `unvested` over-count and drive `Vault::outstanding` negative.
        // This was found by the differential test in `scripts/verify-math.mjs`
        // (stage 3, seed 411); one comparison removes the assumption entirely.
        let vested = core::cmp::max(accrued, stream.withdrawn);

        let unvested = stream
            .total_amount
            .checked_sub(vested)
            .ok_or(BulkheadError::InvariantViolated)?;
        (was_active, vested, unvested)
    };

    let vault_key = ctx.accounts.vault.key();
    let stream_key = ctx.accounts.stream.key();
    let recipient = ctx.accounts.stream.recipient;

    {
        let stream = &mut ctx.accounts.stream;
        stream.frozen_vested = vested;
        stream.cancelled_at = now;
        stream.status = StreamStatus::Cancelled;
    }
    {
        let vault = &mut ctx.accounts.vault;
        vault.outstanding = vault
            .outstanding
            .checked_sub(unvested)
            .ok_or(BulkheadError::InvariantViolated)?;
        if was_active {
            vault.active_streams = vault.active_streams.saturating_sub(1);
        }
    }

    emit!(StreamCancelled {
        vault: vault_key,
        stream: stream_key,
        recipient,
        vested,
        returned: unvested,
    });

    Ok(())
}

// ================================================================ close

/// Reclaim a fully settled stream account's rent.
///
/// Permissionless, and the rent is hard-coded to go to the vault's creator. A
/// caller cannot redirect it, which removes the usual "whoever calls close
/// sweeps the rent" footgun.
#[derive(Accounts)]
#[instruction(index: u64)]
pub struct CloseStream<'info> {
    pub caller: Signer<'info>,

    /// CHECK: PDA seed component for `vault`, and the destination for the
    /// reclaimed rent. Validated transitively by the vault's seed derivation.
    #[account(mut)]
    pub creator: UncheckedAccount<'info>,

    pub mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        seeds = [VAULT_SEED, creator.key().as_ref(), mint.key().as_ref()],
        bump,
        constraint = vault.mint == mint.key() @ BulkheadError::MintMismatch
    )]
    pub vault: Box<Account<'info, Vault>>,

    #[account(
        mut,
        close = creator,
        seeds = [STREAM_SEED, vault.key().as_ref(), &index.to_le_bytes()],
        bump,
        has_one = vault @ BulkheadError::InvariantViolated
    )]
    pub stream: Box<Account<'info, Stream>>,
}

pub fn close_stream(ctx: Context<CloseStream>, index: u64) -> Result<()> {
    require!(
        ctx.accounts.stream.index == index,
        BulkheadError::InvalidStreamIndex
    );
    // `close` runs in `exit()`, *after* this handler, so the guard has to live
    // here. A stream whose recipient has not yet claimed everything it owes
    // must remain on chain.
    require!(
        ctx.accounts.stream.is_settled(),
        BulkheadError::StreamNotSettled
    );

    emit!(StreamClosed {
        vault: ctx.accounts.vault.key(),
        stream: ctx.accounts.stream.key(),
        rent_receiver: ctx.accounts.creator.key(),
    });

    Ok(())
}

// ============================================================= transfer

/// Reassign the beneficiary of a live stream.
///
/// Recipient-only, and re-gated by the allow-list so transferring can never be
/// used to route a stream to an address the operator deliberately excluded.
#[derive(Accounts)]
#[instruction(index: u64)]
pub struct TransferStream<'info> {
    pub recipient: Signer<'info>,

    /// CHECK: the incoming beneficiary. Only stored and used as a PDA seed
    /// component; never invoked.
    pub new_recipient: UncheckedAccount<'info>,

    /// CHECK: PDA seed component for `vault`.
    pub creator: UncheckedAccount<'info>,

    pub mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        seeds = [VAULT_SEED, creator.key().as_ref(), mint.key().as_ref()],
        bump,
        constraint = vault.mint == mint.key() @ BulkheadError::MintMismatch
    )]
    pub vault: Box<Account<'info, Vault>>,

    #[account(
        mut,
        seeds = [STREAM_SEED, vault.key().as_ref(), &index.to_le_bytes()],
        bump,
        has_one = vault @ BulkheadError::InvariantViolated,
        constraint = stream.recipient == recipient.key() @ BulkheadError::UnauthorizedRecipient
    )]
    pub stream: Box<Account<'info, Stream>>,

    /// Required when the vault policy enforces an allow-list.
    #[account(
        seeds = [ALLOWANCE_SEED, vault.key().as_ref(), new_recipient.key().as_ref()],
        bump
    )]
    pub allowance: Option<Box<Account<'info, RecipientAllowance>>>,
}

pub fn transfer_stream(ctx: Context<TransferStream>, index: u64) -> Result<()> {
    require!(
        ctx.accounts.stream.index == index,
        BulkheadError::InvalidStreamIndex
    );
    require!(
        ctx.accounts.stream.is_pending() || ctx.accounts.stream.is_active(),
        BulkheadError::StreamNotActive
    );

    let new_recipient = ctx.accounts.new_recipient.key();
    require!(
        new_recipient != Pubkey::default(),
        BulkheadError::UnauthorizedRecipient
    );

    if ctx.accounts.vault.policy.require_allowlist {
        let allowance = ctx
            .accounts
            .allowance
            .as_ref()
            .ok_or(BulkheadError::RecipientNotAllowed)?;
        require!(
            allowance.vault == ctx.accounts.vault.key() && allowance.recipient == new_recipient,
            BulkheadError::RecipientNotAllowed
        );
    }

    let vault_key = ctx.accounts.vault.key();
    let stream_key = ctx.accounts.stream.key();
    let old_recipient = ctx.accounts.stream.recipient;

    ctx.accounts.stream.recipient = new_recipient;

    emit!(StreamTransferred {
        vault: vault_key,
        stream: stream_key,
        old_recipient,
        new_recipient,
    });

    Ok(())
}
