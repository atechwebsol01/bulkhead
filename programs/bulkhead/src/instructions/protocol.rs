//! Protocol-level configuration, admin handover and the global kill switch.

use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::BulkheadError;
use crate::events::*;
use crate::state::ProtocolConfig;

#[derive(Accounts)]
pub struct InitializeProtocol<'info> {
    /// Pays for the config account and becomes the initial admin.
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        init,
        payer = admin,
        space = 8 + ProtocolConfig::INIT_SPACE,
        seeds = [PROTOCOL_SEED],
        bump
    )]
    pub config: Account<'info, ProtocolConfig>,

    pub system_program: Program<'info, System>,
}

pub fn initialize_protocol(
    ctx: Context<InitializeProtocol>,
    fee_bps: u16,
    fee_treasury: Pubkey,
) -> Result<()> {
    require!(fee_bps <= MAX_FEE_BPS, BulkheadError::FeeTooHigh);

    let config = &mut ctx.accounts.config;
    config.admin = ctx.accounts.admin.key();
    config.pending_admin = Pubkey::default();
    config.fee_treasury = fee_treasury;
    config.fee_bps = fee_bps;
    config.paused = false;
    config.total_vaults = 0;

    emit!(ProtocolInitialized {
        admin: config.admin,
        fee_treasury,
        fee_bps,
    });

    Ok(())
}

/// Shared account set for admin-gated protocol mutations.
///
/// `has_one = admin` is the primary authorisation check; the `seeds` +
/// `bump` constraint independently re-derives the canonical config PDA, so a
/// forged account cannot be substituted even if `has_one` were ever misused.
#[derive(Accounts)]
pub struct ProtocolAdmin<'info> {
    pub admin: Signer<'info>,

    #[account(
        mut,
        has_one = admin @ BulkheadError::UnauthorizedAdmin,
        seeds = [PROTOCOL_SEED],
        bump
    )]
    pub config: Account<'info, ProtocolConfig>,
}

pub fn update_protocol_fee(ctx: Context<ProtocolAdmin>, fee_bps: u16) -> Result<()> {
    require!(fee_bps <= MAX_FEE_BPS, BulkheadError::FeeTooHigh);
    ctx.accounts.config.fee_bps = fee_bps;
    emit!(ProtocolFeeUpdated { fee_bps });
    Ok(())
}

pub fn update_fee_treasury(ctx: Context<ProtocolAdmin>, fee_treasury: Pubkey) -> Result<()> {
    ctx.accounts.config.fee_treasury = fee_treasury;
    emit!(FeeTreasuryUpdated { fee_treasury });
    Ok(())
}

pub fn pause_protocol(ctx: Context<ProtocolAdmin>, paused: bool) -> Result<()> {
    ctx.accounts.config.paused = paused;
    emit!(ProtocolPauseUpdated { paused });
    Ok(())
}

pub fn nominate_admin(ctx: Context<ProtocolAdmin>, new_admin: Pubkey) -> Result<()> {
    require!(
        new_admin != Pubkey::default(),
        BulkheadError::UnauthorizedAdmin
    );
    let config = &mut ctx.accounts.config;
    config.pending_admin = new_admin;
    emit!(AdminNominated {
        current_admin: config.admin,
        new_admin,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    pub pending_admin: Signer<'info>,

    #[account(
        mut,
        seeds = [PROTOCOL_SEED],
        bump,
        constraint = config.pending_admin == pending_admin.key() @ BulkheadError::NoPendingAdmin
    )]
    pub config: Account<'info, ProtocolConfig>,
}

pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
    let config = &mut ctx.accounts.config;
    let old_admin = config.admin;
    config.admin = config.pending_admin;
    config.pending_admin = Pubkey::default();
    emit!(AdminTransferred {
        old_admin,
        new_admin: config.admin,
    });
    Ok(())
}
