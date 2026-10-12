"use client";

import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Feedback";
import type { StreamView, ViewerRole } from "@/lib/bulkhead";

export type StreamAction =
  | "withdraw"
  | "activate"
  | "cancel"
  | "close"
  | "transfer";

export function StreamActions({
  stream,
  role,
  busy,
  onAction,
}: {
  stream: StreamView;
  role: ViewerRole;
  busy: StreamAction | null;
  onAction: (action: StreamAction) => void;
}) {
  const connected = role !== "observer";
  const isAuthority = role === "authority";

  const buttons: Array<{
    action: StreamAction;
    label: string;
    variant: "primary" | "secondary" | "ghost" | "danger";
    enabled: boolean;
    title: string;
  }> = [];

  if (stream.state === "pending") {
    buttons.push({
      action: "activate",
      label: "Activate",
      variant: "secondary",
      enabled: isAuthority,
      title: isAuthority ? "Activate once the timelock has elapsed" : "Authority only",
    });
  }

  if (stream.state !== "pending" && stream.claimable > 0n) {
    buttons.push({
      action: "withdraw",
      label: "Withdraw",
      variant: "primary",
      enabled: connected,
      title: connected ? "Withdraw vested funds" : "Recipient or a signer must be connected",
    });
  }

  if ((stream.state === "pending" || stream.state === "active") && stream.cancellable) {
    buttons.push({
      action: "cancel",
      label: "Cancel",
      variant: "ghost",
      enabled: isAuthority,
      title: isAuthority ? "Stop accrual; vested funds stay claimable" : "Authority only",
    });
  }

  if ((stream.state === "active" || stream.state === "pending") && isAuthority) {
    buttons.push({
      action: "transfer",
      label: "Transfer",
      variant: "ghost",
      enabled: true,
      title: "Reassign the recipient (re-checks policy)",
    });
  }

  if (stream.state === "completed" || (stream.state === "cancelled" && stream.claimable === 0n)) {
    buttons.push({
      action: "close",
      label: "Close",
      variant: "ghost",
      enabled: isAuthority,
      title: isAuthority ? "Reclaim the stream account rent" : "Authority only",
    });
  }

  if (buttons.length === 0) {
    return <span className="text-[12px] text-faint">No actions</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {buttons.map((button) => (
        <Button
          key={button.action}
          variant={button.variant}
          size="sm"
          disabled={!button.enabled || busy !== null}
          title={button.title}
          onClick={() => onAction(button.action)}
        >
          {busy === button.action ? <Spinner className="h-3.5 w-3.5" /> : null}
          {button.label}
        </Button>
      ))}
    </div>
  );
}
