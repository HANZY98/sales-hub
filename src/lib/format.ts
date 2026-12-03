/** Display helpers. Everything is shown in UK formats. */
import type { DateRange } from "./logic";

const LOCALE = "en-GB";

export function num(value: number): string {
  return value.toLocaleString(LOCALE);
}

/** Conversion rate as a percentage, or a dash when there are no leads to divide by. */
export function pct(rate: number, leads: number): string {
  return leads > 0 ? `${(rate * 100).toFixed(1)}%` : "–";
}

export function fmtDate(date: Date | null): string {
  return date ? date.toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" }) : "–";
}

export function fmtTime(date: Date): string {
  return date.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
}

/** Turns any Zoho field value into readable text for the lead view. */
export function formatValue(value: unknown): string {
  if (value == null || value === "") return "–";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    const parts = value.map(formatValue).filter((part) => part !== "–");
    return parts.length > 0 ? parts.join(", ") : "–";
  }
  if (typeof value === "object") {
    const object = value as Record<string, unknown>;
    if (object.name != null) return String(object.name);
    if (object.display_value != null) return String(object.display_value);
    return "–";
  }
  if (typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}T/.test(value)) {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime())) return `${fmtDate(date)}, ${fmtTime(date)}`;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [year, month, day] = value.split("-").map(Number);
      return fmtDate(new Date(year, month - 1, day));
    }
  }
  return String(value);
}

export type RangeKey = "day" | "week" | "month" | "year" | "all";

export const RANGE_OPTIONS: { key: RangeKey; label: string }[] = [
  { key: "day", label: "Day" },
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
  { key: "year", label: "Year" },
  { key: "all", label: "All time" },
];

/**
 * The current day, week, month or year, from its start up to now.
 * Weeks start on Monday. "all" has no start, so nothing is left out,
 * including records that carry no date.
 */
export function rangeFor(key: RangeKey, now: Date): DateRange {
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  switch (key) {
    case "all":
      return { from: null, to: null };
    case "day":
      return { from: new Date(year, month, day), to: null };
    case "week": {
      const daysSinceMonday = (now.getDay() + 6) % 7;
      return { from: new Date(year, month, day - daysSinceMonday), to: null };
    }
    case "month":
      return { from: new Date(year, month, 1), to: null };
    case "year":
      return { from: new Date(year, 0, 1), to: null };
  }
}

/** Plain description of the period, shown beside the drop-down. */
export function describeRange(key: RangeKey, range: DateRange): string {
  if (key === "all") return "all dates";
  if (key === "day") return `Today, ${fmtDate(range.from)}`;
  return `${fmtDate(range.from)} to today`;
}
