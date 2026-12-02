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

export type RangeKey = "30" | "90" | "month" | "lastMonth" | "year" | "all" | "custom";

export const RANGE_OPTIONS: { key: RangeKey; label: string }[] = [
  { key: "30", label: "Last 30 days" },
  { key: "90", label: "Last 90 days" },
  { key: "month", label: "This month" },
  { key: "lastMonth", label: "Last month" },
  { key: "year", label: "This year" },
  { key: "all", label: "All time" },
  { key: "custom", label: "Custom dates" },
];

function parseDay(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

/** Date range for a period choice. Custom "to" dates include the whole of that day. */
export function rangeFor(key: RangeKey, custom: { from: string; to: string }, now: Date): DateRange {
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  switch (key) {
    case "30":
      return { from: new Date(year, month, day - 30), to: null };
    case "90":
      return { from: new Date(year, month, day - 90), to: null };
    case "month":
      return { from: new Date(year, month, 1), to: null };
    case "lastMonth":
      return { from: new Date(year, month - 1, 1), to: new Date(year, month, 1) };
    case "year":
      return { from: new Date(year, 0, 1), to: null };
    case "custom": {
      const to = parseDay(custom.to);
      return {
        from: parseDay(custom.from),
        to: to ? new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1) : null,
      };
    }
    default:
      return { from: null, to: null };
  }
}
