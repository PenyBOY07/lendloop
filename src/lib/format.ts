import { ConvexError } from "convex/values";

export function formatDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export const formatRange = (start: string, end: string) =>
  start === end ? formatDate(start) : `${formatDate(start)} – ${formatDate(end)}`;

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

/** "2 days ago", "5 minutes ago". */
export function timeAgo(ms: number, now = Date.now()) {
  const seconds = Math.round((ms - now) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

/** Local date (not UTC) as YYYY-MM-DD, for <input type="date"> defaults. */
export function localIsoDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Show the server's safe, user-facing message; hide anything unexpected. */
export function errorMessage(e: unknown) {
  if (e instanceof ConvexError && typeof e.data?.message === "string") return e.data.message;
  return "Something went wrong. Please try again.";
}
