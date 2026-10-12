use anchor_lang::prelude::*;

/// Every failure mode the program can produce, with a human-readable message
/// surfaced in transaction logs and in the generated IDL.
///
/// Error codes are grouped by the layer that raises them so a failing
/// transaction is self-describing: `60xx` protocol, `61xx` vault/policy,
/// `62xx` stream, `63xx` arithmetic and token.
#[error_code]
pub enum BulkheadError {
    // ---------------------------------------------------------------- protocol
    #[msg("The protocol is paused")]
    ProtocolPaused = 6000,
    #[msg("The protocol fee exceeds the hard maximum")]
    FeeTooHigh,
    #[msg("Only the current admin may perform this action")]
    UnauthorizedAdmin,
    #[msg("No admin transfer is pending, or the signer is not the nominee")]
    NoPendingAdmin,

    // ------------------------------------------------------------ vault/policy
    #[msg("The vault is paused by its authority")]
    VaultPaused = 6100,
    #[msg("The vault is frozen by its guardian")]
    VaultFrozen,
    #[msg("Signer is not the vault authority")]
    UnauthorizedAuthority,
    #[msg("Signer is not the vault guardian")]
    UnauthorizedGuardian,
    #[msg("The guardian must not be the default pubkey")]
    InvalidGuardian,
    #[msg("The supplied mint does not match the vault mint")]
    MintMismatch,
    #[msg("Mint decimals exceed the supported maximum")]
    DecimalsTooLarge,
    #[msg("Minimum stream duration exceeds maximum stream duration")]
    InvalidDurationRange,
    #[msg("Timelock exceeds the protocol maximum")]
    TimelockTooLong,
    #[msg("Epoch configuration is invalid")]
    InvalidEpochConfig,
    #[msg("The recipient is not on the vault allow-list")]
    RecipientNotAllowed,
    #[msg("The fee treasury account does not match the configured treasury")]
    FeeTreasuryMismatch,

    // ------------------------------------------------------------------ stream
    #[msg("Amount must be greater than zero")]
    ZeroAmount = 6200,
    #[msg("Stream duration is below the effective minimum")]
    DurationTooShort,
    #[msg("Stream duration exceeds the effective maximum")]
    DurationTooLong,
    #[msg("Stream end timestamp must be after its effective start timestamp")]
    InvalidSchedule,
    #[msg("Cliff timestamp must fall inside the stream window")]
    InvalidCliff,
    #[msg("Stream amount exceeds the per-stream maximum")]
    StreamAmountTooLarge,
    #[msg("The vault commitment cap would be exceeded")]
    CommitmentCapExceeded,
    #[msg("The per-epoch spend cap would be exceeded")]
    EpochCapExceeded,
    #[msg("Stream is not pending activation")]
    StreamNotPending,
    #[msg("The timelock on this stream has not elapsed")]
    TimelockActive,
    #[msg("Stream is not active")]
    StreamNotActive,
    #[msg("Stream has been cancelled and cannot be reassigned")]
    StreamCancelled,
    #[msg("Stream is not marked as cancellable")]
    StreamNotCancellable,
    #[msg("Stream is not fully settled")]
    StreamNotSettled,
    #[msg("There is nothing to withdraw from this stream")]
    NothingToWithdraw,
    #[msg("Signer is not the stream recipient")]
    UnauthorizedRecipient,
    #[msg("Stream index does not match the stream account")]
    InvalidStreamIndex,

    // -------------------------------------------------------- arithmetic/token
    #[msg("Arithmetic overflow")]
    Overflow = 6300,
    #[msg("The vault does not hold enough uncommitted balance")]
    InsufficientAvailable,
    #[msg("Amount received is below the caller's minimum (transfer fee?)")]
    SlippageExceeded,
    #[msg("Internal accounting invariant violated")]
    InvariantViolated,
}
