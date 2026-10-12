/**
 * Conversions between Unix seconds (what the chain stores) and the
 * `datetime-local` string format the browser uses for date/time inputs.
 */

function pad(value: number, width = 2): string {
  return value.toString().padStart(width, "0");
}

/** Unix seconds -> "YYYY-MM-DDTHH:mm" in the viewer's local timezone. */
export function toDateTimeLocal(seconds: bigint | number): string {
  const value = typeof seconds === "bigint" ? Number(seconds) : seconds;
  const date = new Date(value * 1000);
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/** "YYYY-MM-DDTHH:mm" (local) -> Unix seconds, or null when unparseable. */
export function fromDateTimeLocal(value: string): bigint | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const date = new Date(trimmed);
  const ms = date.getTime();
  if (!Number.isFinite(ms)) return null;
  return BigInt(Math.floor(ms / 1000));
}

export function unixNowSeconds(): bigint {
  return BigInt(Math.floor(Date.now() / 1000));
}
