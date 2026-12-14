"use client";

import { Fragment, useState } from "react";
import { fmtDate, num, pct } from "@/lib/format";
import type { GroupStat, SourceRow } from "@/lib/logic";
import { Bar, EmptyNote, Panel, PersonName } from "./ui";

/** Rows shown before "Show more". Sources with leads in the period are always shown. */
const ROWS_SHOWN = 8;

const linkClass = "font-semibold text-brand-strong hover:underline";

/**
 * Every lead source, ranked by conversion rate, with the sources that sent
 * nothing in the period listed underneath. Clicking a source limits the page
 * to its leads; clicking it again, or "Show all sources", goes back. Each row
 * is worked out as the headline figures are, so a picked row and the headline
 * show the same leads, conversions and rate.
 */
export function LeadSources({
  rows,
  picked,
  onPick,
  onShowAllTime,
  smallSampleBelow,
  unranked = "",
  unrankedParts = [],
}: {
  /** The row that gathers every other source. It sits last and is not given a rank. */
  unranked?: string;
  /** The sources that row is made of. They drop down under it while it is picked. */
  unrankedParts?: GroupStat[];
  rows: SourceRow[];
  /** The source the page is limited to, or null for every source. */
  picked: string | null;
  onPick: (source: string | null) => void;
  /** Switches the period to all time. Left out when it already is. */
  onShowAllTime?: () => void;
  smallSampleBelow: number;
}) {
  const [showAll, setShowAll] = useState(false);

  const withLeads = rows.filter((row) => row.leads > 0 || row.conversions > 0).length;
  const limit = Math.max(withLeads, ROWS_SHOWN);
  const pickedRow = picked == null ? null : (rows.find((row) => row.key === picked) ?? null);
  // A picked source is never hidden behind "Show more".
  const expanded = showAll || (pickedRow != null && rows.indexOf(pickedRow) >= limit);
  const visible = expanded ? rows : rows.slice(0, limit);
  const topRate = Math.max(0, ...rows.map((row) => row.rate));

  return (
    <Panel title="Lead sources" hint="Best to worst by conversion rate">
      {rows.length === 0 ? (
        <EmptyNote>No leads have a lead source set.</EmptyNote>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-mute">
              <th className="w-10 py-2.5 pl-5 font-medium">#</th>
              <th className="py-2.5 font-medium">Source</th>
              <th className="py-2.5 pr-4 text-right font-medium">Leads</th>
              <th className="py-2.5 pr-4 text-right font-medium">Conversions</th>
              <th className="w-40 py-2.5 pr-5 font-medium">Rate</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row, index) => {
              const selected = row === pickedRow;
              // Conversions follow their own date, so a source can have them in a period when it sent no leads.
              const noLeads = row.leads === 0;
              const quiet = noLeads && row.conversions === 0;
              // The row for every other source opens to list them when it is picked.
              const opens = row.key === unranked && unrankedParts.length > 0;
              return (
                <Fragment key={row.key}>
                <tr
                  aria-current={selected ? "true" : undefined}
                  className={`border-b border-line last:border-0 ${selected ? "bg-brand-soft/60" : ""}`}
                >
                  <td className={`py-3 pl-5 text-mute tabular-nums ${selected ? "shadow-[inset_3px_0_0_var(--color-brand)]" : ""}`}>
                    {quiet || row.key === unranked ? "–" : index + 1}
                  </td>
                  <td className="py-3 pr-3 font-medium text-navy">
                    <PersonName
                      name={row.key}
                      title={
                        opens
                          ? selected
                            ? "Hide these sources and show all sources"
                            : `Show ${row.key} leads only and list the sources counted here`
                          : selected
                            ? "Show all sources"
                            : `Show ${row.key} leads only`
                      }
                      onPick={() => onPick(selected ? null : row.key)}
                    />
                    {opens ? (
                      <span className="ml-1.5 text-[11px] text-mute" aria-hidden="true">
                        {selected ? "▾" : "▸"}
                      </span>
                    ) : null}
                    {noLeads ? (
                      row.latest ? (
                        <span className="ml-2 text-[11px] font-medium whitespace-nowrap text-mute">
                          last lead {fmtDate(row.latest)}
                        </span>
                      ) : null
                    ) : row.leads < smallSampleBelow ? (
                      <span className="ml-2 rounded bg-panel px-1.5 py-0.5 text-[11px] font-medium text-mute">small sample</span>
                    ) : null}
                  </td>
                  <td className={`py-3 pr-4 text-right tabular-nums ${noLeads ? "text-mute" : ""}`}>{num(row.leads)}</td>
                  <td className={`py-3 pr-4 text-right tabular-nums ${quiet ? "text-mute" : ""}`}>{num(row.conversions)}</td>
                  <td className="py-3 pr-5">
                    <div className="flex items-center gap-2.5">
                      <Bar share={topRate > 0 ? row.rate / topRate : 0} />
                      <span
                        className={`w-12 shrink-0 text-right tabular-nums ${noLeads ? "text-mute" : "font-semibold text-navy"}`}
                      >
                        {pct(row.rate, row.leads)}
                      </span>
                    </div>
                  </td>
                </tr>
                {opens && selected
                  ? unrankedParts.map((part) => (
                      <tr key={`${row.key}:${part.key}`} className="border-b border-line bg-panel/50 text-[13px] last:border-0">
                        <td className="py-2 pl-5" />
                        <td className="py-2 pr-3 pl-4 text-charcoal">{part.key}</td>
                        <td className="py-2 pr-4 text-right text-charcoal tabular-nums">{num(part.leads)}</td>
                        <td className="py-2 pr-4 text-right text-charcoal tabular-nums">{num(part.conversions)}</td>
                        <td className="py-2 pr-5">
                          <div className="flex items-center gap-2.5">
                            <Bar share={topRate > 0 ? part.rate / topRate : 0} />
                            <span className="w-12 shrink-0 text-right text-charcoal tabular-nums">
                              {pct(part.rate, part.leads)}
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))
                  : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}

      {rows.length > limit && !(expanded && !showAll) ? (
        <div className="border-t border-line px-5 py-3 text-sm">
          <button type="button" onClick={() => setShowAll(!showAll)} className={linkClass}>
            {showAll ? "Show fewer sources" : `Show ${num(rows.length - limit)} more ${rows.length - limit === 1 ? "source" : "sources"}`}
          </button>
        </div>
      ) : null}

      {pickedRow ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line bg-panel/60 px-5 py-3 text-sm text-charcoal">
          <span>
            {pickedRow.leads === 0
              ? `No ${pickedRow.key} leads were received in this period.`
              : `This page is showing ${pickedRow.key} leads only.`}
          </span>
          {pickedRow.leads === 0 && onShowAllTime ? (
            <button type="button" onClick={onShowAllTime} className={linkClass}>
              Show all time
            </button>
          ) : null}
          <button type="button" onClick={() => onPick(null)} className={linkClass}>
            Show all sources
          </button>
        </div>
      ) : null}
    </Panel>
  );
}
