import type { ReactNode } from "react";
import { num, pct } from "@/lib/format";
import type { Funnel, LeadResult } from "@/lib/logic";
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
 * When `of` is given, the figure reads as "20 / 107 | 18.7%": the count, the
 * total it is out of, then the percentage after a bar.
 */
export function Kpi({
  label,
  value,
  of,
  rate,
  note,
  tone,
  info,
}: {
  label: string;
  value: string;
  /** The total the figure is out of, shown after a slash. */
  of?: string;
  rate?: string;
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
      <p className={`mt-2 flex flex-wrap items-baseline gap-x-2.5 font-display font-extrabold tracking-tight tabular-nums ${tone}`}>
        <span className="text-4xl">{value}</span>
        {of ? <span className="text-2xl">/ {of}</span> : null}
        {rate ? (
          <>
            {of ? <span className="text-2xl text-mute font-semibold">|</span> : null}
            <span className="text-2xl">{rate}</span>
          </>
        ) : null}
      </p>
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
  converted: { label: "Sale", className: "bg-good-soft text-good-strong" },
  applied: { label: "Application", className: "bg-warn-soft text-warn" },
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

/** How many columns FunnelHead and FunnelCells take up. */
export function funnelColumns(funnel: boolean): number {
  return funnel ? 5 : 3;
}

/**
 * The column headings of a figures table, after the name column. With the
 * funnel: leads, then applications and the share of leads that became one,
 * then sales and the share of applications that became one. Without it, for
 * periods that start before the application step was recorded: leads,
 * conversions and the conversion rate.
 */
export function FunnelHead({ funnel }: { funnel: boolean }) {
  if (!funnel) {
    return (
      <>
        <th className="py-2.5 pr-4 text-right align-bottom font-medium">Leads</th>
        <th className="py-2.5 pr-4 text-right align-bottom font-medium">Conversions</th>
        <th className="w-40 py-2.5 pr-5 align-bottom font-medium">Rate</th>
      </>
    );
  }
  return (
    <>
      <th className="py-2.5 pr-4 text-right align-bottom font-medium">Leads</th>
      <th className="py-2.5 pr-3 text-right align-bottom font-medium">Applications</th>
      <th className="w-24 py-2.5 pr-4 text-right align-bottom leading-tight font-medium">Lead → application</th>
      <th className="py-2.5 pr-3 text-right align-bottom font-medium">Sales</th>
      <th className="w-24 py-2.5 pr-5 text-right align-bottom leading-tight font-medium">Application → sale</th>
    </>
  );
}

/**
 * One row's figures under FunnelHead. A sale is still an application, so the
 * applications figure never falls when an application moves on to a sale.
 */
export function FunnelCells({
  stat,
  funnel,
  topRate = 0,
  pad = "py-3",
  quiet = false,
  strong = true,
  alreadyApplied = false,
}: {
  /**
   * True for the application form's row: every lead in it is already an
   * application, so lead to application is shown as N/A instead of a rate.
   */
  alreadyApplied?: boolean;
  stat: Funnel;
  /** True to show the application step; false for leads, conversions and rate only. */
  funnel: boolean;
  /** The best conversion rate in the table, which the rate bars are drawn against. Not used with the funnel. */
  topRate?: number;
  /** Vertical padding, to match the row. */
  pad?: string;
  /** True for a row with no leads, which is shown greyed. */
  quiet?: boolean;
  /** False for a sub-row, whose rates are not shown in bold. */
  strong?: boolean;
}) {
  const count = `${pad} text-right tabular-nums ${quiet ? "text-mute" : strong ? "" : "text-charcoal"}`;
  const rate = `${pad} text-right tabular-nums ${quiet ? "text-mute" : strong ? "font-semibold text-navy" : "text-charcoal"}`;
  if (!funnel) {
    return (
      <>
        <td className={`${count} pr-4`}>{num(stat.leads)}</td>
        <td className={`${count} pr-4`}>{num(stat.conversions)}</td>
        <td className={`${pad} pr-5`}>
          <div className="flex items-center gap-2.5">
            <Bar share={topRate > 0 ? stat.rate / topRate : 0} />
            <span
              className={`w-12 shrink-0 text-right tabular-nums ${quiet ? "text-mute" : strong ? "font-semibold text-navy" : "text-charcoal"}`}
            >
              {pct(stat.rate, stat.leads)}
            </span>
          </div>
        </td>
      </>
    );
  }
  return (
    <>
      <td className={`${count} pr-4`}>{num(stat.leads)}</td>
      <td className={`${count} pr-3`}>{num(stat.applications)}</td>
      {alreadyApplied ? (
        <td className={`${pad} pr-4 text-right text-mute`} title="Not applicable: these came in as applications">
          N/A
        </td>
      ) : (
        <td
          className={`${rate} pr-4`}
          title={`${num(stat.applications)} of ${num(stat.leads)} leads became an application`}
        >
          {pct(stat.applicationRate, stat.leads)}
        </td>
      )}
      <td className={`${count} pr-3`}>{num(stat.conversions)}</td>
      <td
        className={`${rate} pr-5`}
        title={`${num(stat.conversions)} of ${num(stat.applications)} applications became a sale`}
      >
        {pct(stat.saleRate, stat.applications)}
      </td>
    </>
  );
}

export const inputClass =
  "h-9 rounded-lg border border-line bg-white px-3 text-sm text-navy placeholder:text-mute hover:border-mute";
