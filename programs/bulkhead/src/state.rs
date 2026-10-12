//! Account state.
//!
//! ## Design notes for auditors
//!
//! * No bump values are stored. Every PDA is validated at use time with
//!   Anchor's `seeds` + `bump` constraints, which enforce the *canonical*
//!   (highest) bump returned by `find_program_address`. This removes the
//!   "stale / non-canonical stored bump" class of bug entirely.
//! * Vault authority and mint are duplicated onto every downstream account so
//!   that the vault PDA can always be re-derived from external inputs rather
//!   than from the vault's own (circular) field reads.
//! * The vault PDA is seeded on `creator` (immutable) and `mint` (immutable),
//!   **never** on `authority`. Seeding a PDA on a mutable field means an
//!   authority handover silently relocates the vault to a new address,
//!   orphaning its token account and every live stream. The `creator` field
//!   exists purely to keep the address stable across authority rotation.
//! * `Vault::outstanding` is the only piece of balance bookkeeping that is
//!   *not* derived. Free balance is always computed as
//!   `token_account.amount - outstanding`, never stored, so the vault can never
//!   "forget" an unsolicited deposit.

use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::BulkheadError;

/// Singleton protocol configuration. Address: `[b"protocol"]`.
#[account]
#[derive(InitSpace)]
pub struct ProtocolConfig {
    /// Current admin. Intended to be a governance PDA or a hardware-backed key.
    pub admin: Pubkey,
    /// Nominee for a two-step admin transfer. `Pubkey::default()` when none.
    pub pending_admin: Pubkey,
    /// Destination for protocol fees. Must own the token accounts that receive them.
    pub fee_treasury: Pubkey,
    /// Protocol fee in basis points, capped by [`MAX_FEE_BPS`].
    pub fee_bps: u16,
    /// Global kill switch. Blocks vault creation, stream creation, and
    /// authority-initiated discretionary outflows.
    ///
    /// It deliberately does **not** block `activate_stream`, `withdraw_stream`,
    /// `fund_vault` or `close_stream`. None of those is a new commitment or a
    /// discretionary outflow: activation flips a status byte and moves nothing,
    /// withdrawal pays a recipient money the vault already owes them, funding
    /// moves money *in*, and closing reclaims rent. See the note in
    /// `instructions::stream::activate_stream` for why gating activation here
    /// would be actively harmful rather than merely redundant.
    pub paused: bool,
    /// Lifetime count of vaults created. Informational.
    pub total_vaults: u64,
}

/// A spending firewall attached to a vault.
///
/// Every field is either an absolute cap or an allow-list switch. A zero value
/// on a cap means "no cap from the vault"; the hard protocol ceilings in
/// [`crate::constants`] still apply.
#[derive(
    AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default, InitSpace,
)]
pub struct VaultPolicy {
    /// Maximum `total_amount` of a single stream. 0 = unlimited.
    pub max_stream_amount: u64,
    /// Maximum sum of `total_amount` across all live streams. 0 = unlimited.
    pub max_total_commitment: u64,
    /// Minimum stream duration in seconds. 0 = the protocol minimum.
    pub min_stream_duration: i64,
    /// Maximum stream duration in seconds. 0 = the protocol maximum.
    pub max_stream_duration: i64,
    /// Maximum `total_amount` creatable per epoch. 0 = unlimited.
    pub per_epoch_cap: u64,
    /// Length of an epoch in seconds. Required when `per_epoch_cap != 0`.
    pub epoch_seconds: i64,
    /// Delay between stream creation and its earliest possible activation.
    pub timelock_seconds: i64,
    /// When true, streams may only be created for allow-listed recipients.
    pub require_allowlist: bool,
}

impl VaultPolicy {
    /// Rejects policies that can never be satisfied or that exceed the hard
    /// protocol ceilings. Called on every path that writes a policy.
    pub fn validate(&self) -> Result<()> {
        if self.min_stream_duration != 0 {
            require!(
                self.min_stream_duration >= MIN_STREAM_DURATION,
                BulkheadError::DurationTooShort
            );
            require!(
                self.min_stream_duration <= MAX_STREAM_DURATION,
                BulkheadError::DurationTooLong
            );
        }
        if self.max_stream_duration != 0 {
            require!(
                self.max_stream_duration >= MIN_STREAM_DURATION,
                BulkheadError::DurationTooShort
            );
            require!(
                self.max_stream_duration <= MAX_STREAM_DURATION,
                BulkheadError::DurationTooLong
            );
        }
        if self.min_stream_duration != 0 && self.max_stream_duration != 0 {
            require!(
                self.max_stream_duration >= self.min_stream_duration,
                BulkheadError::InvalidDurationRange
            );
        }
        require!(self.timelock_seconds >= 0, BulkheadError::TimelockTooLong);
        require!(
            self.timelock_seconds <= MAX_TIMELOCK_SECONDS,
            BulkheadError::TimelockTooLong
        );
        if self.per_epoch_cap != 0 {
            require!(
                self.epoch_seconds >= MIN_EPOCH_SECONDS && self.epoch_seconds <= MAX_EPOCH_SECONDS,
                BulkheadError::InvalidEpochConfig
            );
        }
        Ok(())
    }

    /// Effective minimum duration for a stream under this policy.
    pub fn effective_min_duration(&self) -> i64 {
        if self.min_stream_duration == 0 {
            MIN_STREAM_DURATION
        } else {
            self.min_stream_duration
        }
    }

    /// Effective maximum duration for a stream under this policy.
    pub fn effective_max_duration(&self) -> i64 {
        if self.max_stream_duration == 0 {
            MAX_STREAM_DURATION
        } else {
            self.max_stream_duration
        }
    }

    /// Per-stream cap check.
    pub fn check_stream_amount(&self, amount: u64) -> Result<()> {
        if self.max_stream_amount != 0 {
            require!(
                amount <= self.max_stream_amount,
                BulkheadError::StreamAmountTooLarge
            );
        }
        Ok(())
    }

    /// Duration window check.
    pub fn check_duration(&self, duration: i64) -> Result<()> {
        require!(
            duration >= self.effective_min_duration(),
            BulkheadError::DurationTooShort
        );
        require!(
            duration <= self.effective_max_duration(),
            BulkheadError::DurationTooLong
        );
        Ok(())
    }

    /// Total-commitment cap check against the value the vault *would* hold.
    pub fn check_commitment(&self, would_be_outstanding: u64) -> Result<()> {
        if self.max_total_commitment != 0 {
            require!(
                would_be_outstanding <= self.max_total_commitment,
                BulkheadError::CommitmentCapExceeded
            );
        }
        Ok(())
    }
}

/// A program-owned treasury for a single mint.
///
/// Address: `[b"vault", creator, mint]`.
#[account]
#[derive(InitSpace)]
pub struct Vault {
    /// Immutable PDA seed component: the key that created the vault. Kept
    /// separate from `authority` so that authority rotation cannot change the
    /// vault's address.
    pub creator: Pubkey,
    /// The spending authority. Intended to be a Squads v4 vault PDA, not a hot key.
    pub authority: Pubkey,
    /// Nominee for a two-step authority transfer. `Pubkey::default()` when none.
    pub pending_authority: Pubkey,
    /// A one-way brake: may freeze the vault and may lift its own freeze.
    /// The authority can never lift a guardian freeze.
    pub guardian: Pubkey,
    /// The SPL Token or Token-2022 mint this vault holds.
    pub mint: Pubkey,
    /// The vault's own token account. Address: `[b"vault_tokens", vault]`.
    pub token_account: Pubkey,
    /// The firewall.
    pub policy: VaultPolicy,
    /// Lifetime tokens deposited through `fund_vault`.
    pub total_deposited: u64,
    /// Lifetime tokens paid out to recipients through `withdraw_stream`.
    pub total_streamed: u64,
    /// Sum over live streams of `total_amount - withdrawn`.
    pub outstanding: u64,
    /// Lifetime count of streams created. Also the stream index counter.
    pub stream_count: u64,
    /// Number of streams currently `Active` (not `Pending`).
    pub active_streams: u64,
    /// Unix timestamp at which the current epoch opened.
    pub epoch_start: i64,
    /// `total_amount` created during the current epoch.
    pub epoch_spent: u64,
    /// Authority-initiated wind-down. Blocks new commitments only.
    pub paused: bool,
    /// Guardian-initiated emergency stop. Blocks all outflows except
    /// recipient withdrawals of already-vested funds.
    pub frozen: bool,
}

impl Vault {
    /// Free (uncommitted) balance implied by the vault's token account.
    ///
    /// Never stored, so it cannot drift out of sync with reality. If a vault's
    /// token account is credited outside `fund_vault` (a direct transfer), the
    /// surplus simply becomes spendable — which is the intended, documented
    /// behaviour rather than a silent accounting hole.
    pub fn available_from(token_balance: u64, outstanding: u64) -> Result<u64> {
        Ok(token_balance
            .checked_sub(outstanding)
            .ok_or(BulkheadError::InvariantViolated)?)
    }

    /// Applies the policy `per_epoch_cap` window bookkeeping at `now`.
    ///
    /// Returns the epoch spend that will be in force *after* the caller adds
    /// `amount`. Does not mutate.
    pub fn projected_epoch_spend(&self, amount: u64, now: i64) -> Result<u64> {
        let spent = if self.epoch_start == 0
            || (self.policy.epoch_seconds > 0
                && now >= self.epoch_start + self.policy.epoch_seconds)
        {
            0
        } else {
            self.epoch_spent
        };
        Ok(spent.checked_add(amount).ok_or(BulkheadError::Overflow)?)
    }

    /// Commits the epoch rollover, if one is due, then records `amount`.
    pub fn account_epoch_spend(&mut self, amount: u64, now: i64) -> Result<()> {
        if self.epoch_start == 0
            || (self.policy.epoch_seconds > 0
                && now >= self.epoch_start + self.policy.epoch_seconds)
        {
            self.epoch_start = now;
            self.epoch_spent = 0;
        }
        self.epoch_spent = self
            .epoch_spent
            .checked_add(amount)
            .ok_or(BulkheadError::Overflow)?;
        Ok(())
    }

    /// True when the vault is accepting *new* commitments.
    pub fn accepts_commitments(&self, protocol_paused: bool) -> Result<()> {
        require!(!protocol_paused, BulkheadError::ProtocolPaused);
        require!(!self.paused, BulkheadError::VaultPaused);
        require!(!self.frozen, BulkheadError::VaultFrozen);
        Ok(())
    }

    /// True when authority-initiated discretionary outflows are permitted.
    pub fn accepts_discretionary_outflow(&self, protocol_paused: bool) -> Result<()> {
        require!(!protocol_paused, BulkheadError::ProtocolPaused);
        require!(!self.frozen, BulkheadError::VaultFrozen);
        Ok(())
    }
}

/// Lifecycle of a stream.
///
/// `Pending -> Active -> Completed`
/// `Pending -> Cancelled`  (nothing had vested)
/// `Active  -> Cancelled`  (vested amount stays claimable by the recipient)
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum StreamStatus {
    /// Created, but inside its timelock window and not yet earning.
    Pending,
    /// Earning. Recipients may withdraw at any time.
    Active,
    /// Cancelled by the authority. The recipient may still withdraw the
    /// amount that had vested at the moment of cancellation.
    Cancelled,
    /// Fully paid out.
    Completed,
}

/// A linear, cliffed payment stream out of a vault.
///
/// Address: `[b"stream", vault, index.to_le_bytes()]`.
#[account]
pub struct Stream {
    /// The vault this stream draws from.
    pub vault: Pubkey,
    /// Current beneficiary. Transferable by the beneficiary.
    pub recipient: Pubkey,
    /// Monotonic index within the vault.
    pub index: u64,
    /// Amount that will have vested once the stream completes.
    pub total_amount: u64,
    /// Amount already paid to recipients. Never exceeds the vested amount.
    pub withdrawn: u64,
    /// Vested amount frozen at cancellation. Only meaningful once `cancelled_at != 0`.
    pub frozen_vested: u64,
    /// Vesting start. Clamped at creation to `max(requested_start, executable_at)`.
    pub start_ts: i64,
    /// Earliest timestamp at which accrual begins.
    pub cliff_ts: i64,
    /// Timestamp at which the whole `total_amount` has vested.
    pub end_ts: i64,
    /// Timestamp of cancellation, or 0.
    pub cancelled_at: i64,
    /// Earliest timestamp at which `activate_stream` may succeed (`created_at + timelock`).
    pub executable_at: i64,
    /// Lifecycle state.
    pub status: StreamStatus,
    /// When false, `cancel_stream` is permanently rejected for this stream.
    pub cancellable: bool,
}

impl Stream {
    pub fn is_pending(&self) -> bool {
        matches!(self.status, StreamStatus::Pending)
    }

    pub fn is_active(&self) -> bool {
        matches!(self.status, StreamStatus::Active)
    }

    pub fn is_cancelled(&self) -> bool {
        matches!(self.status, StreamStatus::Cancelled)
    }

    pub fn is_completed(&self) -> bool {
        matches!(self.status, StreamStatus::Completed)
    }

    /// Amount accrued at `now`, honouring the cancellation freeze.
    ///
    /// This is the single source of truth for "what does this stream owe right
    /// now". `withdraw_stream` must never re-derive it independently, and a
    /// cancelled stream must never fall back to recomputing from `end_ts`
    /// (which would retroactively pay out the whole `total_amount`).
    pub fn vested_at(&self, now: i64) -> Result<u64> {
        if self.is_pending() {
            return Ok(0);
        }
        if self.cancelled_at != 0 {
            return Ok(self.frozen_vested);
        }
        crate::math::vested_amount(
            self.total_amount,
            self.start_ts,
            self.cliff_ts,
            self.end_ts,
            now,
        )
    }

    /// Total amount this stream will ever pay out, given its current state.
    pub fn lifetime_payout(&self) -> u64 {
        if self.cancelled_at != 0 {
            self.frozen_vested
        } else {
            self.total_amount
        }
    }

    /// True once every token this stream will ever owe has been paid.
    pub fn is_settled(&self) -> bool {
        self.withdrawn >= self.lifetime_payout() && !self.is_pending()
    }
}

/// Membership entry on a vault's recipient allow-list.
///
/// Address: `[b"allowance", vault, recipient]`. Existence is the permission.
#[account]
#[derive(InitSpace)]
pub struct RecipientAllowance {
    pub vault: Pubkey,
    pub recipient: Pubkey,
}
