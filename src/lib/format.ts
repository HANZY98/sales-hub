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

export type RangeKey = "day" | "week" | "month" | "year" | "all" | "custom";

/** Inclusive calendar dates chosen for a custom period. */
export interface CustomRange {
  from: Date;
  to: Date;
}

export const RANGE_OPTIONS: { key: Exclude<RangeKey, "custom">; label: string }[] = [
  { key: "day", label: "Day" },
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
  { key: "year", label: "Year" },
  { key: "all", label: "All time" },
];

/** Midnight on this calendar day, in local time. */
export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** The day after this calendar day, at midnight. Used as an exclusive end. */
export function dayAfter(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
}

/**
 * The current day, week, month or year, from its start up to now.
 * Weeks start on Monday. "all" has no start, so nothing is left out,
 * including records that carry no date. "custom" needs the chosen dates.
 */
export function rangeFor(key: RangeKey, now: Date, custom: CustomRange | null = null): DateRange {
  if (key === "custom") {
    if (!custom) return rangeFor("month", now);
    const from = startOfDay(custom.from);
    const to = startOfDay(custom.to);
    const first = from <= to ? from : to;
    const last = from <= to ? to : from;
    return { from: first, to: dayAfter(last) };
  }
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

/** Short label for the Period control itself. */
export function periodLabel(key: RangeKey, custom: CustomRange | null): string {
  if (key === "custom" && custom) {
    const from = startOfDay(custom.from);
    const to = startOfDay(custom.to);
    const first = from <= to ? from : to;
    const last = from <= to ? to : from;
    if (first.getTime() === last.getTime()) return fmtDate(first);
    return `${fmtDate(first)} – ${fmtDate(last)}`;
  }
  if (key === "custom") return "Date range";
  return RANGE_OPTIONS.find((option) => option.key === key)?.label ?? "Period";
}

/** Plain description of the period, shown beside the drop-down. */
export function describeRange(key: RangeKey, range: DateRange, custom: CustomRange | null = null): string {
  if (key === "all") return "all dates";
  if (key === "custom") {
    if (!custom) return "choose dates";
    const from = startOfDay(custom.from);
    const to = startOfDay(custom.to);
    const first = from <= to ? from : to;
    const last = from <= to ? to : from;
    if (first.getTime() === last.getTime()) return fmtDate(first);
    return `${fmtDate(first)} to ${fmtDate(last)}`;
  }
  if (key === "day") return `Today, ${fmtDate(range.from)}`;
  return `${fmtDate(range.from)} to today`;
}
