import type { ReactNode } from "react";
import type { LeadResult } from "@/lib/logic";
import { InfoTip } from "./info-tip";

/** White card with a title bar. */
export function Panel({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-white">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-5 py-3.5">
        <h2 className="font-display text-[15px] font-bold text-navy">{title}</h2>
        {hint ? <p className="text-xs text-mute">{hint}</p> : null}
      </header>
      {children}
    </section>
  );
}

/**
 * One headline figure with a short explanation under it. `info` adds an "i"
 * symbol next to the heading that shows a longer explanation on hover.
 */
export function Kpi({
  label,
  value,
  note,
  tone,
  info,
}: {
  label: string;
  value: string;
  note: string;
  tone: string;
  info?: ReactNode;
}) {
  return (
    <div className="relative rounded-xl border border-line bg-white p-5">
      <div className="flex items-center gap-1.5">
        <p className="text-[13px] font-medium text-body">{label}</p>
        {info ? <InfoTip label={`How the ${label.toLowerCase()} figure is worked out`}>{info}</InfoTip> : null}
      </div>
      <p className={`mt-2 font-display text-4xl font-extrabold tracking-tight tabular-nums ${tone}`}>{value}</p>
      <p className="mt-1.5 text-xs text-mute">{note}</p>
    </div>
  );
}

/** A team member's or lead source's name, as a button when clicking it shows its figures on their own. */
export function PersonName({ name, onPick, title }: { name: string; onPick?: () => void; title?: string }) {
  if (!onPick) return <>{name}</>;
  return (
    <button
      type="button"
      onClick={onPick}
      title={title ?? `Show ${name} on their own`}
      className="text-left font-medium text-navy underline decoration-mute/60 underline-offset-4 hover:text-brand-strong hover:decoration-brand-strong"
    >
      {name}
    </button>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <p className="px-5 py-8 text-center text-sm text-mute">{children}</p>;
}

const RESULT_STYLE: Record<LeadResult, { label: string; className: string }> = {
  converted: { label: "Converted", className: "bg-good-soft text-good-strong" },
  duplicate: { label: "Repeat enquiry", className: "bg-panel text-body" },
  open: { label: "Open", className: "bg-brand-soft text-brand-strong" },
};

export function ResultBadge({ result }: { result: LeadResult }) {
  const style = RESULT_STYLE[result];
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${style.className}`}>
      {style.label}
    </span>
  );
}

export function resultLabel(result: LeadResult): string {
  return RESULT_STYLE[result].label;
}

/** Horizontal bar showing a share of the largest value in its table. */
export function Bar({ share, tone = "brand" }: { share: number; tone?: "brand" | "good" }) {
  const width = Math.max(0, Math.min(1, share)) * 100;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-panel" aria-hidden="true">
      <div className={`h-full rounded-full ${tone === "good" ? "bg-good" : "bg-brand"}`} style={{ width: `${width}%` }} />
    </div>
  );
}

export const inputClass =
  "h-9 rounded-lg border border-line bg-white px-3 text-sm text-navy placeholder:text-mute hover:border-mute";
