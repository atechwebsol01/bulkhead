//! Protocol-wide constants.
//!
//! Every value in this file is compiled into the program. None of them can be
//! changed at runtime, which means the *hard* ceilings on fees, durations and
//! timelocks can only move through a program upgrade (a governance action).
//! Vault policies may only ever narrow these limits, never widen them.

/// PDA seed for the singleton [`crate::state::ProtocolConfig`] account.
pub const PROTOCOL_SEED: &[u8] = b"protocol";
/// PDA seed prefix for [`crate::state::Vault`] accounts.
pub const VAULT_SEED: &[u8] = b"vault";
/// PDA seed prefix for the token account owned by a vault.
pub const VAULT_TOKENS_SEED: &[u8] = b"vault_tokens";
/// PDA seed prefix for [`crate::state::Stream`] accounts.
pub const STREAM_SEED: &[u8] = b"stream";
/// PDA seed prefix for [`crate::state::RecipientAllowance`] accounts.
pub const ALLOWANCE_SEED: &[u8] = b"allowance";

/// Denominator for basis-point arithmetic.
pub const BPS_DENOMINATOR: u64 = 10_000;

/// Hard ceiling on the protocol fee: 1.00%.
pub const MAX_FEE_BPS: u16 = 100;

/// Vaults may only hold mints with at most this many decimals. Bounds the
/// magnitude of `amount * elapsed` intermediates and keeps the UI sane.
pub const MAX_MINT_DECIMALS: u8 = 9;

/// A stream may not be shorter than one minute.
pub const MIN_STREAM_DURATION: i64 = 60;

/// A stream may not be longer than ten years.
pub const MAX_STREAM_DURATION: i64 = 10 * 365 * 24 * 60 * 60;

/// A vault policy may not impose a timelock longer than thirty days.
pub const MAX_TIMELOCK_SECONDS: i64 = 30 * 24 * 60 * 60;

/// Bounds on a vault's epoch length when an epoch cap is configured.
pub const MIN_EPOCH_SECONDS: i64 = 60;
pub const MAX_EPOCH_SECONDS: i64 = 365 * 24 * 60 * 60;

/// Largest number of distinct recipient allow-list entries we recommend; the
/// program itself is unbounded, this is a operational guard used by tooling.
pub const RECOMMENDED_MAX_ALLOWLIST: u64 = 4_096;

/// Serialized size of a [`crate::state::Stream`] account, including the
/// 8-byte Anchor discriminator.
///
/// Declared explicitly (rather than derived) because [`crate::state::Stream`]
/// carries an enum field, and auditors should be able to verify the layout by
/// reading one constant instead of reasoning about derive output.
pub const STREAM_SPACE: usize = 8  // discriminator
    + 32 // vault
    + 32 // recipient
    + 8  // index
    + 8  // total_amount
    + 8  // withdrawn
    + 8  // frozen_vested
    + 8  // start_ts
    + 8  // cliff_ts
    + 8  // end_ts
    + 8  // cancelled_at
    + 8  // executable_at
    + 1  // status
    + 1; // cancellable
