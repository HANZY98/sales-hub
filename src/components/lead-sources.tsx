"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { HUB_CONFIG } from "@/config/hub";
import { fmtDate, num, pct } from "@/lib/format";
import { ownSourceOf, type GroupStat, type Lead, type SourceRow } from "@/lib/logic";
import { openInZoho } from "@/lib/zoho";
import { Bar, EmptyNote, Panel, PersonName, ResultBadge } from "./ui";

/** Rows shown before "Show more". Sources with leads in the period are always shown. */
const ROWS_SHOWN = 8;
/** Leads listed under a row at first, and how many more each "Show more" adds. */
const LEADS_SHOWN = 20;
const LEADS_MORE = 50;

const linkClass = "font-semibold text-brand-strong hover:underline";

/**
 * The leads counted in a row, listed under it, newest first. A name opens the
 * lead in Zoho. Long lists are shown a batch at a time.
 */
function LeadRows({ leads, preview, indent }: { leads: Lead[]; preview: boolean; indent: string }) {
  const [shown, setShown] = useState(LEADS_SHOWN);
  const left = leads.length - shown;
  return (
    <>
      {leads.slice(0, shown).map((lead) => (
        <tr key={lead.id} className="border-b border-line bg-white text-[13px] last:border-0">
          <td className="py-2 pl-5" />
          <td className={`py-2 pr-3 ${indent}`} colSpan={4}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <button
                type="button"
                disabled={preview}
                title={preview ? "Open in Zoho is not available in the preview" : "Open in Zoho"}
                onClick={() => openInZoho(HUB_CONFIG.module, lead.id)}
                className="truncate font-medium text-navy underline decoration-mute/60 underline-offset-4 hover:text-brand-strong hover:decoration-brand-strong disabled:cursor-not-allowed disabled:no-underline disabled:hover:text-navy"
              >
                {lead.name}
              </button>
              <ResultBadge result={lead.result} />
              <span className="text-mute">Received {fmtDate(lead.created)}</span>
              {lead.owner ? <span className="text-mute">· {lead.owner}</span> : null}
            </div>
          </td>
        </tr>
      ))}
      {left > 0 ? (
        <tr className="border-b border-line bg-white text-[13px] last:border-0">
          <td className="py-2 pl-5" />
          <td className={`py-2 pr-3 ${indent}`} colSpan={4}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <button type="button" onClick={() => setShown(shown + LEADS_MORE)} className={linkClass}>
                Show {num(Math.min(LEADS_MORE, left))} more {Math.min(LEADS_MORE, left) === 1 ? "lead" : "leads"}
              </button>
              {left > LEADS_MORE ? (
                <button type="button" onClick={() => setShown(leads.length)} className={linkClass}>
                  Show all {num(leads.length)}
                </button>
              ) : null}
              <span className="text-mute">
                Showing {num(shown)} of {num(leads.length)}
              </span>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

/**
 * Every lead source, ranked by conversion rate, with the sources that sent
 * nothing in the period listed underneath. Clicking a source limits the page
 * to its leads and lists them under its row; clicking it again, or "Show all
 * sources", goes back. Each row is worked out as the headline figures are, so
 * a picked row and the headline show the same leads, conversions and rate.
 * The "Other" row opens to its sources instead, and each of those opens to the
 * leads counted in it.
 */
export function LeadSources({
  rows,
  picked,
  onPick,
  onShowAllTime,
  smallSampleBelow,
  unranked = "",
  unrankedParts = [],
  unrankedLeads = [],
  pickedLeads = [],
  preview = false,
}: {
  /** The leads of the picked source in this period, newest first. Listed under its row. */
  pickedLeads?: Lead[];
  /** The row that gathers every other source. It sits last and is not given a rank. */
  unranked?: string;
  /** The sources that row is made of. They drop down under it while it is picked. */
  unrankedParts?: GroupStat[];
  /** The leads counted in that row in this period, newest first. */
  unrankedLeads?: Lead[];
  /** True in the made-up preview, where Open in Zoho is not available. */
  preview?: boolean;
  rows: SourceRow[];
  /** The source the page is limited to, or null for every source. */
  picked: string | null;
  onPick: (source: string | null) => void;
  /** Switches the period to all time. Left out when it already is. */
  onShowAllTime?: () => void;
  smallSampleBelow: number;
}) {
  const [showAll, setShowAll] = useState(false);
  const [openPart, setOpenPart] = useState<string | null>(null);

  const withLeads = rows.filter((row) => row.leads > 0).length;
  const limit = Math.max(withLeads, ROWS_SHOWN);
  const pickedRow = picked == null ? null : (rows.find((row) => row.key === picked) ?? null);
  // A picked source is never hidden behind "Show more".
  const expanded = showAll || (pickedRow != null && rows.indexOf(pickedRow) >= limit);
  const visible = expanded ? rows : rows.slice(0, limit);
  const topRate = Math.max(0, ...rows.map((row) => row.rate));
  const otherOpen = pickedRow != null && pickedRow.key === unranked && unrankedParts.length > 0;

  // Closing Other, or picking another source, hides the lead list under a part.
  useEffect(() => {
    if (!otherOpen) setOpenPart(null);
  }, [otherOpen]);

  const partLeads = useMemo(
    () => (openPart == null ? [] : unrankedLeads.filter((lead) => ownSourceOf(lead) === openPart)),
    [unrankedLeads, openPart],
  );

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
              const quiet = row.leads === 0;
              // The row for every other source opens to list them when it is picked.
              const opens = row.key === unranked && unrankedParts.length > 0;
              return (
                <Fragment key={row.key}>
                  <tr
                    aria-current={selected ? "true" : undefined}
                    className={`border-b border-line last:border-0 ${selected ? "bg-brand-soft/60" : ""}`}
                  >
                    <td
                      className={`py-3 pl-5 text-mute tabular-nums ${selected ? "shadow-[inset_3px_0_0_var(--color-brand)]" : ""}`}
                    >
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
                              ? "Hide these leads and show all sources"
                              : quiet
                                ? `Show ${row.key} leads only`
                                : `Show ${row.key} leads only and list them here`
                        }
                        onPick={() => onPick(selected ? null : row.key)}
                      />
                      {opens || !quiet ? (
                        <span className="ml-1.5 text-[11px] text-mute" aria-hidden="true">
                          {selected ? "▾" : "▸"}
                        </span>
                      ) : null}
                      {quiet ? (
                        row.latest ? (
                          <span className="ml-2 text-[11px] font-medium whitespace-nowrap text-mute">
                            last lead {fmtDate(row.latest)}
                          </span>
                        ) : null
                      ) : row.leads < smallSampleBelow ? (
                        <span className="ml-2 rounded bg-panel px-1.5 py-0.5 text-[11px] font-medium text-mute">
                          small sample
                        </span>
                      ) : null}
                    </td>
                    <td className={`py-3 pr-4 text-right tabular-nums ${quiet ? "text-mute" : ""}`}>{num(row.leads)}</td>
                    <td className={`py-3 pr-4 text-right tabular-nums ${quiet ? "text-mute" : ""}`}>
                      {num(row.conversions)}
                    </td>
                    <td className="py-3 pr-5">
                      <div className="flex items-center gap-2.5">
                        <Bar share={topRate > 0 ? row.rate / topRate : 0} />
                        <span
                          className={`w-12 shrink-0 text-right tabular-nums ${quiet ? "text-mute" : "font-semibold text-navy"}`}
                        >
                          {pct(row.rate, row.leads)}
                        </span>
                      </div>
                    </td>
                  </tr>
                  {opens && selected
                    ? unrankedParts.map((part) => {
                        const partOpen = openPart === part.key;
                        const canOpen = part.leads > 0;
                        return (
                          <Fragment key={`${row.key}:${part.key}`}>
                            <tr
                              className={`border-b border-line bg-panel/50 text-[13px] last:border-0 ${partOpen ? "bg-brand-soft/40" : ""}`}
                            >
                              <td className="py-2 pl-5" />
                              <td className="py-2 pr-3 pl-4 text-charcoal">
                                {canOpen ? (
                                  <>
                                    <PersonName
                                      name={part.key}
                                      title={partOpen ? `Hide ${part.key} leads` : `List the ${part.key} leads`}
                                      onPick={() => setOpenPart(partOpen ? null : part.key)}
                                    />
                                    <span className="ml-1.5 text-[11px] text-mute" aria-hidden="true">
                                      {partOpen ? "▾" : "▸"}
                                    </span>
                                  </>
                                ) : (
                                  part.key
                                )}
                              </td>
                              <td className="py-2 pr-4 text-right text-charcoal tabular-nums">{num(part.leads)}</td>
                              <td className="py-2 pr-4 text-right text-charcoal tabular-nums">
                                {num(part.conversions)}
                              </td>
                              <td className="py-2 pr-5">
                                <div className="flex items-center gap-2.5">
                                  <Bar share={topRate > 0 ? part.rate / topRate : 0} />
                                  <span className="w-12 shrink-0 text-right text-charcoal tabular-nums">
                                    {pct(part.rate, part.leads)}
                                  </span>
                                </div>
                              </td>
                            </tr>
                            {partOpen ? (
                              <LeadRows key={`${row.key}:${part.key}`} leads={partLeads} preview={preview} indent="pl-8" />
                            ) : null}
                          </Fragment>
                        );
                      })
                    : null}
                  {selected && !opens && pickedLeads.length > 0 ? (
                    <LeadRows key={row.key} leads={pickedLeads} preview={preview} indent="pl-4" />
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}

      {rows.length > limit && !(expanded && !showAll) ? (
        <div className="border-t border-line px-5 py-3 text-sm">
          <button type="button" onClick={() => setShowAll(!showAll)} className={linkClass}>
            {showAll
              ? "Show fewer sources"
              : `Show ${num(rows.length - limit)} more ${rows.length - limit === 1 ? "source" : "sources"}`}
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
