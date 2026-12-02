import type { ReactNode } from "react";
import type { LeadResult } from "@/lib/logic";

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
