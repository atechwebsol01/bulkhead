use anchor_lang::prelude::*;

use crate::state::{StreamStatus, VaultPolicy};

// ----------------------------------------------------------------- protocol

#[event]
pub struct ProtocolInitialized {
    pub admin: Pubkey,
    pub fee_treasury: Pubkey,
    pub fee_bps: u16,
}

#[event]
pub struct ProtocolFeeUpdated {
    pub fee_bps: u16,
}

#[event]
pub struct FeeTreasuryUpdated {
    pub fee_treasury: Pubkey,
}

#[event]
pub struct ProtocolPauseUpdated {
    pub paused: bool,
}

#[event]
pub struct AdminNominated {
    pub current_admin: Pubkey,
    pub new_admin: Pubkey,
}

#[event]
pub struct AdminTransferred {
    pub old_admin: Pubkey,
    pub new_admin: Pubkey,
}

// -------------------------------------------------------------------- vault

#[event]
pub struct VaultCreated {
    pub vault: Pubkey,
    pub authority: Pubkey,
    pub guardian: Pubkey,
    pub mint: Pubkey,
    pub token_account: Pubkey,
    pub policy: VaultPolicy,
}

#[event]
pub struct VaultPolicyUpdated {
    pub vault: Pubkey,
    pub policy: VaultPolicy,
}

#[event]
pub struct VaultGuardianUpdated {
    pub vault: Pubkey,
    pub guardian: Pubkey,
}

#[event]
pub struct VaultAuthorityNominated {
    pub vault: Pubkey,
    pub new_authority: Pubkey,
}

#[event]
pub struct VaultAuthorityTransferred {
    pub vault: Pubkey,
    pub old_authority: Pubkey,
    pub new_authority: Pubkey,
}

#[event]
pub struct VaultPauseUpdated {
    pub vault: Pubkey,
    pub paused: bool,
}

#[event]
pub struct VaultFreezeUpdated {
    pub vault: Pubkey,
    pub frozen: bool,
    /// True when the guardian froze the vault, false when the guardian lifted it.
    pub by_guardian: bool,
}

#[event]
pub struct VaultFunded {
    pub vault: Pubkey,
    pub funder: Pubkey,
    pub requested: u64,
    /// Tokens credited to the vault, measured as an actual balance delta.
    pub received: u64,
}

#[event]
pub struct VaultWithdrawn {
    pub vault: Pubkey,
    pub recipient: Pubkey,
    pub amount: u64,
}

#[event]
pub struct RecipientAllowanceUpdated {
    pub vault: Pubkey,
    pub recipient: Pubkey,
    pub allowed: bool,
}

// ------------------------------------------------------------------- stream

#[event]
pub struct StreamCreated {
    pub vault: Pubkey,
    pub stream: Pubkey,
    pub index: u64,
    pub recipient: Pubkey,
    pub total_amount: u64,
    pub protocol_fee: u64,
    pub start_ts: i64,
    pub cliff_ts: i64,
    pub end_ts: i64,
    pub executable_at: i64,
    pub cancellable: bool,
    pub status: StreamStatus,
}

#[event]
pub struct StreamActivated {
    pub vault: Pubkey,
    pub stream: Pubkey,
}

#[event]
pub struct StreamWithdrawn {
    pub vault: Pubkey,
    pub stream: Pubkey,
    pub recipient: Pubkey,
    pub amount: u64,
    pub total_withdrawn: u64,
}

#[event]
pub struct StreamCancelled {
    pub vault: Pubkey,
    pub stream: Pubkey,
    pub recipient: Pubkey,
    /// Amount that had vested and remains claimable by the recipient.
    pub vested: u64,
    /// Unvested amount released back to the vault's free balance.
    pub returned: u64,
}

#[event]
pub struct StreamClosed {
    pub vault: Pubkey,
    pub stream: Pubkey,
    pub rent_receiver: Pubkey,
}

#[event]
pub struct StreamTransferred {
    pub vault: Pubkey,
    pub stream: Pubkey,
    pub old_recipient: Pubkey,
    pub new_recipient: Pubkey,
}
