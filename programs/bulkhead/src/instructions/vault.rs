//! Vault lifecycle: creation, policy, deposits, allow-list and the guardian brake.
//!
//! Every instruction in this file that targets a vault re-derives the vault PDA
//! from `[b"vault", creator, mint]`. `creator` and `mint` are both immutable, so
//! the derivation is total: it can never depend on the vault's own contents.
//!
//! ## Authorisation model
//!
//! | Instruction                | Authority | Guardian |
//! |----------------------------|-----------|----------|
//! | `update_policy`            | yes       | no       |
//! | `set_guardian`             | yes       | no       |
//! | `nominate_authority`       | yes       | no       |
//! | `set_vault_paused`         | yes       | no       |
//! | `guardian_set_frozen`      | **no**    | yes      |
//! | `fund_vault`               | anyone    | —        |
//! | `withdraw_unallocated`     | yes       | no       |
//! | `add_recipient`            | yes       | no       |
//! | `remove_recipient`         | yes       | no       |
//!
//! Note the asymmetry: the guardian can freeze and unfreeze, but can never
//! spend. The authority can spend within policy but **cannot lift a guardian
//! freeze**. That is the whole point of the design — a stolen authority key
//! cannot undo the guardian's brake, so freezing genuinely contains a breach.

use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::constants::*;
use crate::errors::BulkheadError;
use crate::events::*;
use crate::state::{ProtocolConfig, RecipientAllowance, Vault, VaultPolicy};

// ============================================================ create

#[derive(Accounts)]
pub struct CreateVault<'info> {
    /// Pays for both PDAs and becomes the vault's `creator` and first `authority`.
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(mut, seeds = [PROTOCOL_SEED], bump)]
    pub config: Box<Account<'info, ProtocolConfig>>,

    pub mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        init,
        payer = authority,
        space = 8 + Vault::INIT_SPACE,
        seeds = [VAULT_SEED, authority.key().as_ref(), mint.key().as_ref()],
        bump
    )]
    pub vault: Box<Account<'info, Vault>>,

    #[account(
        init,
        payer = authority,
        seeds = [VAULT_TOKENS_SEED, vault.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = vault
    )]
    pub vault_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

pub fn create_vault(
    ctx: Context<CreateVault>,
    policy: VaultPolicy,
    guardian: Pubkey,
) -> Result<()> {
    require!(!ctx.accounts.config.paused, BulkheadError::ProtocolPaused);
    require!(
        guardian != Pubkey::default(),
        BulkheadError::InvalidGuardian
    );
    policy.validate()?;

    // Bounds the magnitude of `total * elapsed` intermediates and keeps every
    // UI presentation of an amount lossless for f64 clients.
    require!(
        ctx.accounts.mint.decimals <= MAX_MINT_DECIMALS,
        BulkheadError::DecimalsTooLarge
    );

    let authority_key = ctx.accounts.authority.key();
    let mint_key = ctx.accounts.mint.key();
    let token_account_key = ctx.accounts.vault_token_account.key();

    ctx.accounts.config.total_vaults = ctx
        .accounts
        .config
        .total_vaults
        .checked_add(1)
        .ok_or(BulkheadError::Overflow)?;

    let vault = &mut ctx.accounts.vault;
    vault.creator = authority_key;
    vault.authority = authority_key;
    vault.pending_authority = Pubkey::default();
    vault.guardian = guardian;
    vault.mint = mint_key;
    vault.token_account = token_account_key;
    vault.policy = policy;
    vault.total_deposited = 0;
    vault.total_streamed = 0;
    vault.outstanding = 0;
    vault.stream_count = 0;
    vault.active_streams = 0;
    vault.epoch_start = 0;
    vault.epoch_spent = 0;
    vault.paused = false;
    vault.frozen = false;

    emit!(VaultCreated {
        vault: vault.key(),
        authority: authority_key,
        guardian,
        mint: mint_key,
        token_account: token_account_key,
        policy,
    });

    Ok(())
}

// ==================================================== authority-only actions

/// Replace the policy. Blocked while frozen so a compromised authority cannot
/// widen its own limits during an active incident.
#[derive(Accounts)]
pub struct UpdatePolicy<'info> {
    pub authority: Signer<'info>,

    /// CHECK: PDA seed component. Immutable; recorded as `Vault::creator`.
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
}

pub fn update_policy(ctx: Context<UpdatePolicy>, policy: VaultPolicy) -> Result<()> {
    require!(!ctx.accounts.vault.frozen, BulkheadError::VaultFrozen);
    policy.validate()?;
    ctx.accounts.vault.policy = policy;
    emit!(VaultPolicyUpdated {
        vault: ctx.accounts.vault.key(),
        policy,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct SetGuardian<'info> {
    pub authority: Signer<'info>,

    /// CHECK: PDA seed component.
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
}

pub fn set_guardian(ctx: Context<SetGuardian>, guardian: Pubkey) -> Result<()> {
    require!(!ctx.accounts.vault.frozen, BulkheadError::VaultFrozen);
    require!(
        guardian != Pubkey::default(),
        BulkheadError::InvalidGuardian
    );
    ctx.accounts.vault.guardian = guardian;
    emit!(VaultGuardianUpdated {
        vault: ctx.accounts.vault.key(),
        guardian,
    });
    Ok(())
}

/// Step 1 of 2. Nominating is safe; nothing changes until the nominee accepts.
#[derive(Accounts)]
pub struct NominateAuthority<'info> {
    pub authority: Signer<'info>,

    /// CHECK: PDA seed component.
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
}

pub fn nominate_authority(ctx: Context<NominateAuthority>, new_authority: Pubkey) -> Result<()> {
    // A frozen vault's authority is fully inert, nomination included. Without
    // this a compromised authority key could install an accomplice as the
    // pending authority during an incident, so that the accomplice inherits
    // control the moment the guardian lifts the freeze.
    require!(!ctx.accounts.vault.frozen, BulkheadError::VaultFrozen);
    require!(
        new_authority != Pubkey::default(),
        BulkheadError::UnauthorizedAuthority
    );
    ctx.accounts.vault.pending_authority = new_authority;
    emit!(VaultAuthorityNominated {
        vault: ctx.accounts.vault.key(),
        new_authority,
    });
    Ok(())
}

/// Step 2 of 2. Only the nominee can complete the handover, which eliminates the
/// "typo the authority into an unusable key" failure mode.
#[derive(Accounts)]
pub struct AcceptAuthority<'info> {
    pub pending_authority: Signer<'info>,

    /// CHECK: PDA seed component. Deliberately *not* the authority: the vault
    /// address must be independent of `Vault::authority`, or this instruction
    /// would move the vault and orphan everything hanging off it.
    pub creator: UncheckedAccount<'info>,

    pub mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        mut,
        seeds = [VAULT_SEED, creator.key().as_ref(), mint.key().as_ref()],
        bump,
        constraint = vault.pending_authority == pending_authority.key() @ BulkheadError::UnauthorizedAuthority,
        constraint = vault.mint == mint.key() @ BulkheadError::MintMismatch
    )]
    pub vault: Box<Account<'info, Vault>>,
}

pub fn accept_authority(ctx: Context<AcceptAuthority>) -> Result<()> {
    // Symmetric with `nominate_authority`: a freeze in progress suspends the
    // handover entirely. The guardian resolves the incident first.
    require!(!ctx.accounts.vault.frozen, BulkheadError::VaultFrozen);

    let vault = &mut ctx.accounts.vault;
    let old_authority = vault.authority;
    vault.authority = vault.pending_authority;
    vault.pending_authority = Pubkey::default();
    emit!(VaultAuthorityTransferred {
        vault: vault.key(),
        old_authority,
        new_authority: vault.authority,
    });
    Ok(())
}

/// Wind-down switch. Blocks *new* commitments only; never blocks a recipient
/// from withdrawing what has already vested.
#[derive(Accounts)]
pub struct SetVaultPaused<'info> {
    pub authority: Signer<'info>,

    /// CHECK: PDA seed component.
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
}

pub fn set_vault_paused(ctx: Context<SetVaultPaused>, paused: bool) -> Result<()> {
    // Part of the freeze invariant: while frozen, *nothing* signed by the
    // authority mutates this vault. See `GuardianSetFrozen`.
    require!(!ctx.accounts.vault.frozen, BulkheadError::VaultFrozen);
    ctx.accounts.vault.paused = paused;
    emit!(VaultPauseUpdated {
        vault: ctx.accounts.vault.key(),
        paused,
    });
    Ok(())
}

// ====================================================== guardian-only action

/// The emergency brake.
///
/// Permissioned to `vault.guardian` in both directions. The authority can never
/// call this, which means a stolen authority key cannot lift the freeze it is
/// trying to escape.
///
/// ## The freeze invariant, stated so it can be checked by inspection
///
/// > While `vault.frozen` is set, **no instruction signed by
/// > `vault.authority` mutates any vault or stream state.**
///
/// Every authority-signed handler carries an explicit
/// `require!(!vault.frozen, ...)`: `update_policy`, `set_guardian`,
/// `nominate_authority`, `accept_authority`, `set_vault_paused`,
/// `withdraw_unallocated`, `add_recipient`, `remove_recipient`,
/// `create_stream` and `cancel_stream`. The exemption list is intentionally
/// short and every entry is justified by the fact that it can only ever
/// *complete an existing obligation to a recipient*:
///
/// | Instruction | Signer | Why it survives a freeze |
/// |---|---|---|
/// | `activate_stream` | anyone | Required for a `Pending` stream to become withdrawable at all; gating it would let a freeze strand vested funds |
/// | `withdraw_stream` | recipient | The whole point of the design |
/// | `transfer_stream` | recipient | Moves no funds; re-gated by the allow-list |
/// | `close_stream` | anyone | Only reachable once a stream is fully settled |
/// | `fund_vault` | anyone | Only ever increases the vault's balance |
/// | `guardian_set_frozen` | guardian | The brake itself |
///
/// A corollary worth stating: because the authority cannot widen its own
/// policy while frozen, and cannot lift the freeze, and cannot cancel, the
/// blast radius of a stolen authority key is bounded by the policy that was in
/// force *before* the theft.
#[derive(Accounts)]
pub struct GuardianSetFrozen<'info> {
    pub guardian: Signer<'info>,

    /// CHECK: PDA seed component.
    pub creator: UncheckedAccount<'info>,

    pub mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        mut,
        seeds = [VAULT_SEED, creator.key().as_ref(), mint.key().as_ref()],
        bump,
        has_one = guardian @ BulkheadError::UnauthorizedGuardian,
        constraint = vault.mint == mint.key() @ BulkheadError::MintMismatch
    )]
    pub vault: Box<Account<'info, Vault>>,
}

pub fn guardian_set_frozen(ctx: Context<GuardianSetFrozen>, frozen: bool) -> Result<()> {
    ctx.accounts.vault.frozen = frozen;
    emit!(VaultFreezeUpdated {
        vault: ctx.accounts.vault.key(),
        frozen,
        by_guardian: true,
    });
    Ok(())
}

// =============================================================== funding

#[derive(Accounts)]
pub struct FundVault<'info> {
    #[account(mut)]
    pub funder: Signer<'info>,

    #[account(seeds = [PROTOCOL_SEED], bump)]
    pub config: Box<Account<'info, ProtocolConfig>>,

    /// CHECK: PDA seed component.
    pub creator: UncheckedAccount<'info>,

    pub mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        mut,
        seeds = [VAULT_SEED, creator.key().as_ref(), mint.key().as_ref()],
        bump,
        constraint = vault.mint == mint.key() @ BulkheadError::MintMismatch
    )]
    pub vault: Box<Account<'info, Vault>>,

    /// The vault's own token account. PDA-validated, so no caller can redirect
    /// the deposit into a token account the vault does not control.
    #[account(
        mut,
        seeds = [VAULT_TOKENS_SEED, vault.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = vault
    )]
    pub vault_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(mut, token::mint = mint, token::authority = funder)]
    pub funder_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    pub token_program: Interface<'info, TokenInterface>,
}

/// Deposit tokens into the vault.
///
/// Accounting credits the **measured balance delta**, not the requested amount.
/// A Token-2022 mint with a `TransferFee` extension credits less than it sends;
/// crediting the request would inflate `total_deposited` and, worse, let the
/// vault believe it holds more than it does. `min_received` lets a funder
/// bound the fee they are willing to absorb.
pub fn fund_vault(ctx: Context<FundVault>, amount: u64, min_received: u64) -> Result<()> {
    require!(amount > 0, BulkheadError::ZeroAmount);
    require!(!ctx.accounts.config.paused, BulkheadError::ProtocolPaused);

    let before = ctx.accounts.vault_token_account.amount;

    token_interface::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            TransferChecked {
                from: ctx.accounts.funder_token_account.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.vault_token_account.to_account_info(),
                authority: ctx.accounts.funder.to_account_info(),
            },
        ),
        amount,
        ctx.accounts.mint.decimals,
    )?;

    // Anchor does not refresh account data after a CPI. Without this `reload`,
    // `vault_token_account.amount` below would still be the pre-transfer value
    // and the measured delta would be zero.
    ctx.accounts.vault_token_account.reload()?;

    let received = ctx
        .accounts
        .vault_token_account
        .amount
        .checked_sub(before)
        .ok_or(BulkheadError::InvariantViolated)?;
    require!(received >= min_received, BulkheadError::SlippageExceeded);

    let vault_key = ctx.accounts.vault.key();
    let funder_key = ctx.accounts.funder.key();

    let vault = &mut ctx.accounts.vault;
    vault.total_deposited = vault
        .total_deposited
        .checked_add(received)
        .ok_or(BulkheadError::Overflow)?;

    emit!(VaultFunded {
        vault: vault_key,
        funder: funder_key,
        requested: amount,
        received,
    });

    Ok(())
}

// ==================================================== uncommitted withdrawal

#[derive(Accounts)]
pub struct WithdrawUnallocated<'info> {
    pub authority: Signer<'info>,

    #[account(seeds = [PROTOCOL_SEED], bump)]
    pub config: Box<Account<'info, ProtocolConfig>>,

    /// CHECK: PDA seed component.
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

    /// Destination. Must be a token account of `mint` controlled by `authority`,
    /// so an authority cannot quietly redirect an exit to a third party.
    #[account(mut, token::mint = mint, token::authority = authority)]
    pub destination: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(
        mut,
        seeds = [VAULT_TOKENS_SEED, vault.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = vault
    )]
    pub vault_token_account: Box<InterfaceAccount<'info, TokenAccount>>,

    pub token_program: Interface<'info, TokenInterface>,
}

/// Withdraw tokens that are not committed to any live stream.
///
/// The amount available is derived (`token_balance - outstanding`), never
/// stored, so a vault cannot accidentally spend money it has already promised
/// to recipients.
pub fn withdraw_unallocated(ctx: Context<WithdrawUnallocated>, amount: u64) -> Result<()> {
    require!(amount > 0, BulkheadError::ZeroAmount);
    ctx.accounts
        .vault
        .accepts_discretionary_outflow(ctx.accounts.config.paused)?;

    let available = Vault::available_from(
        ctx.accounts.vault_token_account.amount,
        ctx.accounts.vault.outstanding,
    )?;
    require!(available >= amount, BulkheadError::InsufficientAvailable);

    let vault_key = ctx.accounts.vault.key();
    let authority_key = ctx.accounts.authority.key();

    let bump = [ctx.bumps.vault_token_account];
    let seeds: &[&[u8]] = &[VAULT_TOKENS_SEED, vault_key.as_ref(), &bump[..]];
    let signer_seeds: &[&[&[u8]]] = &[seeds];

    token_interface::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            TransferChecked {
                from: ctx.accounts.vault_token_account.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.destination.to_account_info(),
                authority: ctx.accounts.vault.to_account_info(),
            },
            signer_seeds,
        ),
        amount,
        ctx.accounts.mint.decimals,
    )?;

    emit!(VaultWithdrawn {
        vault: vault_key,
        recipient: authority_key,
        amount,
    });

    Ok(())
}

// ============================================================= allow-list

#[derive(Accounts)]
pub struct AddRecipient<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    /// CHECK: PDA seed component.
    pub creator: UncheckedAccount<'info>,

    pub mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        seeds = [VAULT_SEED, creator.key().as_ref(), mint.key().as_ref()],
        bump,
        has_one = authority @ BulkheadError::UnauthorizedAuthority,
        constraint = vault.mint == mint.key() @ BulkheadError::MintMismatch
    )]
    pub vault: Box<Account<'info, Vault>>,

    /// CHECK: the key being allow-listed. It is only ever used as a PDA seed
    /// component and copied into the allowance account, never invoked.
    pub recipient: UncheckedAccount<'info>,

    /// Existence of this PDA *is* the permission. `init` fails if the recipient
    /// is already allow-listed, which makes double-adds a hard error rather
    /// than a silent no-op.
    #[account(
        init,
        payer = authority,
        space = 8 + RecipientAllowance::INIT_SPACE,
        seeds = [ALLOWANCE_SEED, vault.key().as_ref(), recipient.key().as_ref()],
        bump
    )]
    pub allowance: Box<Account<'info, RecipientAllowance>>,

    pub system_program: Program<'info, System>,
}

pub fn add_recipient(ctx: Context<AddRecipient>) -> Result<()> {
    require!(!ctx.accounts.vault.frozen, BulkheadError::VaultFrozen);

    let vault_key = ctx.accounts.vault.key();
    let recipient_key = ctx.accounts.recipient.key();

    let allowance = &mut ctx.accounts.allowance;
    allowance.vault = vault_key;
    allowance.recipient = recipient_key;

    emit!(RecipientAllowanceUpdated {
        vault: vault_key,
        recipient: recipient_key,
        allowed: true,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct RemoveRecipient<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    /// CHECK: PDA seed component.
    pub creator: UncheckedAccount<'info>,

    pub mint: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        seeds = [VAULT_SEED, creator.key().as_ref(), mint.key().as_ref()],
        bump,
        has_one = authority @ BulkheadError::UnauthorizedAuthority,
        constraint = vault.mint == mint.key() @ BulkheadError::MintMismatch
    )]
    pub vault: Box<Account<'info, Vault>>,

    /// CHECK: the key being de-listed.
    pub recipient: UncheckedAccount<'info>,

    /// Rent returns to the authority. Existing streams are unaffected: the
    /// allow-list only gates the creation of *new* streams.
    #[account(
        mut,
        close = authority,
        seeds = [ALLOWANCE_SEED, vault.key().as_ref(), recipient.key().as_ref()],
        bump
    )]
    pub allowance: Box<Account<'info, RecipientAllowance>>,
}

pub fn remove_recipient(ctx: Context<RemoveRecipient>) -> Result<()> {
    // Blocked while frozen, even though de-listing cannot move a token. Doing
    // so keeps the freeze invariant *total* and therefore auditable by
    // inspection: while `vault.frozen` is set, no instruction signed by the
    // authority changes any vault or stream state. An exemption here would be a
    // hole in an otherwise mechanical rule.
    require!(!ctx.accounts.vault.frozen, BulkheadError::VaultFrozen);

    let vault_key = ctx.accounts.vault.key();
    let recipient_key = ctx.accounts.recipient.key();

    emit!(RecipientAllowanceUpdated {
        vault: vault_key,
        recipient: recipient_key,
        allowed: false,
    });

    Ok(())
}
