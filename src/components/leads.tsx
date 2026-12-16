"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { HUB_CONFIG } from "@/config/hub";
import { fmtDate, formatValue, num } from "@/lib/format";
import { courseText, fieldLabel, hasApplied, layoutOf, type Lead, type LeadResult } from "@/lib/logic";
import type { HubData } from "@/lib/types";
import { openInZoho } from "@/lib/zoho";
import { EmptyNote, inputClass, ResultBadge } from "./ui";

const PAGE_SIZE = 100;

/** "applications" takes in sales as well: a sale is still an application. */
type Filter = "all" | "applications" | Exclude<LeadResult, "applied">;

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "applications", label: "Applications" },
  { key: "converted", label: "Sales" },
  { key: "duplicate", label: "Repeat enquiries" },
];

function matchesFilter(lead: Lead, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "applications") return hasApplied(lead);
  return lead.result === filter;
}

interface Section {
  title: string;
  rows: { label: string; value: string }[];
}

/** The lead's fields, in the same sections and order as its layout in Zoho. */
function sectionsFor(lead: Lead, data: HubData): Section[] {
  const reference = layoutOf(lead.raw);
  const layout =
    data.layouts.find((candidate) => reference?.id != null && candidate.id === reference.id) ??
    data.layouts.find((candidate) => candidate.name === lead.layoutName);

  const sections = (layout?.sections ?? [])
    .filter((section) => (section.fields?.length ?? 0) > 0)
    .map((section) => ({
      title: section.display_label || section.name || "Details",
      rows: (section.fields ?? []).map((field) => ({
        label: fieldLabel(field),
        value: formatValue(lead.raw[field.api_name]),
      })),
    }));
  if (sections.length > 0) return sections;

  // Layout not available: fall back to every field that has a value.
  const rows = data.fields
    .map((field) => ({ label: fieldLabel(field), value: formatValue(lead.raw[field.api_name]) }))
    .filter((row) => row.value !== "–");
  return rows.length > 0 ? [{ title: "Details", rows }] : [];
}

function LeadDrawer({ lead, data, onClose }: { lead: Lead | null; data: HubData; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (lead && !element.open) element.showModal();
    if (!lead && element.open) element.close();
  }, [lead]);

  const sections = useMemo(() => (lead ? sectionsFor(lead, data) : []), [lead, data]);

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
      aria-labelledby="lead-title"
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-full max-w-xl bg-white p-0 text-body shadow-2xl backdrop:bg-navy/40"
    >
      {lead ? (
        <div className="flex h-full flex-col">
          <header className="border-b border-line px-6 py-5">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 id="lead-title" className="truncate font-display text-xl font-bold text-navy">
                  {lead.name}
                </h2>
                <p className="mt-1 truncate text-sm">{lead.email || "No email"}</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="shrink-0 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-charcoal hover:bg-panel"
              >
                Close
              </button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <ResultBadge result={lead.result} />
              <span className="text-mute">Received {fmtDate(lead.created)}</span>
              {lead.courseStart ? (
                <span className="text-mute">· Course started {fmtDate(lead.courseStart)}</span>
              ) : null}
            </div>
            {lead.applicant ? (
              <p
                className={`mt-3 rounded-lg px-3 py-2 text-sm ${
                  lead.result === "applied" ? "bg-warn-soft text-warn" : "bg-good-soft text-good-strong"
                }`}
              >
                {lead.applicant.via === "historic" ? (
                  <>
                    {lead.result === "converted" ? "Matched to a historic student" : "This person matched a historic student"}
                    {lead.course ? (
                      <>
                        {" "}
                        on <strong className="font-semibold">{lead.course}</strong>
                      </>
                    ) : null}
                    {lead.result === "duplicate" ? ". The sale is credited to their first enquiry." : "."}
                  </>
                ) : (
                  <>
                    {lead.result === "duplicate" ? "This person's application" : "Their application"} is at{" "}
                    <strong className="font-semibold">{lead.applicant.state}</strong>
                    {lead.result === "duplicate" ? ". It is credited to their first enquiry." : "."}
                  </>
                )}
              </p>
            ) : null}
          </header>

          <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
            {sections.length === 0 ? (
              <p className="text-sm text-mute">The layout for this lead could not be read from Zoho.</p>
            ) : (
              sections.map((section, index) => (
                <section key={`${index}-${section.title}`}>
                  <h3 className="font-display text-xs font-bold tracking-wide text-brand-strong uppercase">{section.title}</h3>
                  <dl className="mt-2 divide-y divide-line border-y border-line">
                    {section.rows.map((row, index) => (
                      <div key={`${index}-${row.label}`} className="grid grid-cols-[11rem_minmax(0,1fr)] gap-4 py-2.5 text-sm">
                        <dt className="text-mute">{row.label}</dt>
                        <dd className="break-words whitespace-pre-wrap text-navy">{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))
            )}
          </div>

          <footer className="flex items-center justify-between gap-4 border-t border-line px-6 py-4">
            <p className="text-xs text-mute">
              {lead.layoutName ? `Laid out as the ${lead.layoutName} layout in Zoho.` : "Read-only view."}
            </p>
            <button
              type="button"
              disabled={data.preview}
              onClick={() => openInZoho(HUB_CONFIG.module, lead.id)}
              className="shrink-0 rounded-lg bg-brand-strong px-4 py-2 text-sm font-semibold text-white hover:bg-[#bf3a17] disabled:cursor-not-allowed disabled:bg-line disabled:text-mute"
            >
              {data.preview ? "Open in Zoho (not in preview)" : "Open in Zoho"}
            </button>
          </footer>
        </div>
      ) : null}
    </dialog>
  );
}

export function LeadsView({
  leads,
  data,
  source = null,
  onClearSource,
}: {
  leads: Lead[];
  data: HubData;
  /** The lead source picked on the Overview, which these leads are already limited to. */
  source?: string | null;
  onClearSource?: () => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [shown, setShown] = useState(PAGE_SIZE);
  const [openLead, setOpenLead] = useState<Lead | null>(null);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return leads.filter((lead) => {
      if (!matchesFilter(lead, filter)) return false;
      if (!query) return true;
      return [lead.name, lead.email, lead.source, courseText(lead), lead.owner, lead.callTaker].some((value) =>
        value.toLowerCase().includes(query),
      );
    });
  }, [leads, search, filter]);

  const visible = filtered.slice(0, shown);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setShown(PAGE_SIZE);
          }}
          placeholder="Search name, email, source, course, owner or call taker"
          aria-label="Search leads"
          className={`${inputClass} w-full max-w-sm`}
        />
        <div className="flex rounded-lg border border-line bg-white p-0.5" role="group" aria-label="Filter by result">
          {FILTERS.map((option) => (
            <button
              key={option.key}
              type="button"
              aria-pressed={filter === option.key}
              onClick={() => {
                setFilter(option.key);
                setShown(PAGE_SIZE);
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                filter === option.key ? "bg-navy text-white" : "text-body hover:bg-panel"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        {source ? (
          <button
            type="button"
            onClick={onClearSource}
            title="Show leads from every source"
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-white px-3 text-sm font-medium text-navy hover:border-mute"
          >
            Lead source: {source}
            <span aria-hidden="true" className="text-mute">
              ✕
            </span>
          </button>
        ) : null}
        <p className="ml-auto text-sm text-mute tabular-nums">
          {num(filtered.length)} {filtered.length === 1 ? "lead" : "leads"}
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        {filtered.length === 0 ? (
          <EmptyNote>No leads match.</EmptyNote>
        ) : (
          <table className="w-full min-w-[64rem] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-mute">
                <th className="py-2.5 pl-5 font-medium">Name</th>
                <th className="py-2.5 font-medium">Email</th>
                <th className="py-2.5 font-medium">Source</th>
                <th className="py-2.5 font-medium">Course</th>
                <th className="py-2.5 font-medium">Owner</th>
                <th className="py-2.5 font-medium">Call taker</th>
                <th className="py-2.5 font-medium">Received</th>
                <th className="py-2.5 pr-5 font-medium">Result</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((lead) => (
                <tr key={lead.id} className="border-b border-line last:border-0 hover:bg-panel/60">
                  <td className="py-2.5 pr-3 pl-5">
                    <button
                      type="button"
                      onClick={() => setOpenLead(lead)}
                      className="text-left font-semibold text-navy underline-offset-2 hover:text-brand-strong hover:underline"
                    >
                      {lead.name}
                    </button>
                  </td>
                  <td className="max-w-[15rem] truncate py-2.5 pr-3">{lead.email || "–"}</td>
                  <td className="py-2.5 pr-3">{lead.source || "–"}</td>
                  <td className="max-w-[16rem] truncate py-2.5 pr-3" title={courseText(lead)}>
                    {courseText(lead) || "–"}
                  </td>
                  <td className="py-2.5 pr-3">{lead.owner || "–"}</td>
                  <td className="py-2.5 pr-3">{lead.callTaker || "–"}</td>
                  <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums">{fmtDate(lead.created)}</td>
                  <td className="py-2.5 pr-5">
                    <ResultBadge result={lead.result} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {filtered.length > shown ? (
        <div className="text-center">
          <button
            type="button"
            onClick={() => setShown(shown + PAGE_SIZE)}
            className="rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium text-charcoal hover:bg-panel"
          >
            Show {Math.min(PAGE_SIZE, filtered.length - shown)} more
          </button>
        </div>
      ) : null}

      <LeadDrawer lead={openLead} data={data} onClose={() => setOpenLead(null)} />
    </div>
  );
}
