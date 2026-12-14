import { num } from "@/lib/format";
import type { SourceOption } from "@/lib/logic";
import { inputClass } from "./ui";

/** The biggest sources get a button each; the rest go in the drop-down. */
const BUTTONS = 6;
const ALL = "__all__";

function chipClass(selected: boolean): string {
  return `inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold ${
    selected ? "border-navy bg-navy text-white" : "border-line bg-white text-navy hover:border-mute"
  }`;
}

/**
 * Picks one lead source to show on its own. Each source carries the number of
 * leads it sent in the chosen period. value is null for every source.
 */
export function SourceFilter({
  options,
  value,
  onChange,
}: {
  options: SourceOption[];
  value: string | null;
  onChange: (source: string | null) => void;
}) {
  if (options.length < 2) return null;
  const buttons = options.filter((option) => option.key !== "").slice(0, BUTTONS);
  const rest = options.filter((option) => !buttons.includes(option));
  const inRest = value != null && rest.some((option) => option.key === value);

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by lead source">
      <span className="mr-1 text-sm font-medium text-charcoal">Lead source</span>
      <button type="button" aria-pressed={value == null} onClick={() => onChange(null)} className={chipClass(value == null)}>
        All sources
      </button>
      {buttons.map((option) => {
        const selected = value === option.key;
        return (
          <button
            key={option.key}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(selected ? null : option.key)}
            title={`${num(option.leads)} received in this period, ${num(option.allTime)} in total`}
            className={chipClass(selected)}
          >
            {option.label}
            <span className={`text-xs font-medium tabular-nums ${selected ? "text-white/70" : "text-mute"}`}>
              {num(option.leads)}
            </span>
          </button>
        );
      })}
      {rest.length > 0 ? (
        <select
          aria-label="More lead sources"
          value={inRest ? value : ALL}
          onChange={(event) => onChange(event.target.value === ALL ? null : event.target.value)}
          className={`${inputClass} font-semibold ${inRest ? "border-navy bg-navy text-white hover:border-navy" : ""}`}
        >
          <option value={ALL}>More sources</option>
          {rest.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label} ({num(option.leads)})
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}
