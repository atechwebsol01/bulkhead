import type { PolicyView } from "@/lib/bulkhead";
import { formatAmount, parseAmount } from "@/lib/format";

/**
 * A policy as it exists in a form: every numeric field is a string so the user
 * can clear it, type a partial value, and see validation without the input
 * snapping to zero underneath them. `toPolicyView` is the only place that
 * converts form state into a chain-ready `PolicyView`.
 */

export type PolicyDraft = {
  maxStreamAmount: string;
  maxTotalCommitment: string;
  minStreamDuration: string;
  maxStreamDuration: string;
  perEpochCap: string;
  epochSeconds: string;
  requireAllowlist: boolean;
  timelockSeconds: string;
};

export const DEFAULT_EPOCH_SECONDS = 2_592_000n; // 30 days

export function emptyDraft(): PolicyDraft {
  return {
    maxStreamAmount: "0",
    maxTotalCommitment: "0",
    minStreamDuration: "0",
    maxStreamDuration: "0",
    perEpochCap: "0",
    epochSeconds: DEFAULT_EPOCH_SECONDS.toString(),
    requireAllowlist: false,
    timelockSeconds: "86400",
  };
}

export function draftFromPolicy(policy: PolicyView, decimals: number): PolicyDraft {
  const amount = (value: bigint) =>
    value === 0n ? "0" : formatAmount(value, decimals, { maxFractionDigits: decimals });
  return {
    maxStreamAmount: amount(policy.maxStreamAmount),
    maxTotalCommitment: amount(policy.maxTotalCommitment),
    minStreamDuration: policy.minStreamDuration.toString(),
    maxStreamDuration: policy.maxStreamDuration.toString(),
    perEpochCap: amount(policy.perEpochCap),
    epochSeconds: policy.epochSeconds.toString(),
    requireAllowlist: policy.requireAllowlist,
    timelockSeconds: policy.timelockSeconds.toString(),
  };
}

export type DraftErrors = Partial<Record<keyof PolicyDraft, string>>;

function parseSeconds(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (trimmed === "") return 0n;
  if (!/^\d+$/.test(trimmed)) return null;
  try {
    return BigInt(trimmed);
  } catch {
    return null;
  }
}

/**
 * Validate a draft and convert it. Returns the parsed policy on success, and a
 * map of field-level messages on failure. Amounts use `decimals`.
 */
export function toPolicyView(
  draft: PolicyDraft,
  decimals: number,
): { policy: PolicyView | null; errors: DraftErrors } {
  const errors: DraftErrors = {};

  const amountField = (
    key: "maxStreamAmount" | "maxTotalCommitment" | "perEpochCap",
    label: string,
  ): bigint => {
    const parsed = parseAmount(draft[key] === "" ? "0" : draft[key], decimals);
    if (parsed === null) {
      errors[key] = `Enter a valid ${label} amount.`;
      return 0n;
    }
    return parsed;
  };

  const maxStreamAmount = amountField("maxStreamAmount", "per-stream cap");
  const maxTotalCommitment = amountField("maxTotalCommitment", "total commitment");
  const perEpochCap = amountField("perEpochCap", "per-epoch");

  const parseDuration = (
    key: "minStreamDuration" | "maxStreamDuration" | "epochSeconds" | "timelockSeconds",
    label: string,
  ): bigint => {
    const parsed = parseSeconds(draft[key]);
    if (parsed === null) {
      errors[key] = `${label} must be a whole number of seconds.`;
      return 0n;
    }
    return parsed;
  };

  const minStreamDuration = parseDuration("minStreamDuration", "Minimum duration");
  const maxStreamDuration = parseDuration("maxStreamDuration", "Maximum duration");
  const timelockSeconds = parseDuration("timelockSeconds", "Timelock");
  let epochSeconds = parseDuration("epochSeconds", "Epoch length");

  if (minStreamDuration > 0n && maxStreamDuration > 0n && minStreamDuration >= maxStreamDuration) {
    errors.maxStreamDuration = "Maximum duration must be greater than the minimum.";
  }

  if (epochSeconds === 0n) {
    if (perEpochCap > 0n) {
      errors.epochSeconds = "An epoch length is required when a per-epoch cap is set.";
    } else {
      epochSeconds = DEFAULT_EPOCH_SECONDS;
    }
  }

  if (maxTotalCommitment > 0n && maxStreamAmount > 0n && maxStreamAmount > maxTotalCommitment) {
    errors.maxTotalCommitment = "Total commitment cap cannot be below the per-stream cap.";
  }

  if (Object.keys(errors).length > 0) return { policy: null, errors };

  return {
    policy: {
      maxStreamAmount,
      maxTotalCommitment,
      minStreamDuration,
      maxStreamDuration,
      perEpochCap,
      epochSeconds,
      requireAllowlist: draft.requireAllowlist,
      timelockSeconds,
    },
    errors,
  };
}
