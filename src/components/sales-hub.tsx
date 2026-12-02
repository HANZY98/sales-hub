"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { HUB_CONFIG } from "@/config/hub";
import { buildChecks } from "@/lib/checks";
import { fmtTime, RANGE_OPTIONS, rangeFor, type RangeKey } from "@/lib/format";
import { buildModel, summarise } from "@/lib/logic";
import type { HubData } from "@/lib/types";
import { describeError, loadHubData } from "@/lib/zoho";
import { LeadsView } from "./leads";
import { Overview } from "./overview";
import { SetupCheck } from "./setup-check";
import { inputClass } from "./ui";

type Status = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; data: HubData };
type Tab = "overview" | "leads" | "setup";

const TABS: { key: Tab; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "leads", label: "Leads" },
  { key: "setup", label: "Setup check" },
];

interface Period {
  key: RangeKey;
  from: string;
  to: string;
}

function Ready({ data, tab, period, setPeriod }: { data: HubData; tab: Tab; period: Period; setPeriod: (period: Period) => void }) {
  const rangeKey = period.key;
  const custom = useMemo(() => ({ from: period.from, to: period.to }), [period.from, period.to]);

  const model = useMemo(() => buildModel({ config: HUB_CONFIG, fields: data.fields, records: data.records }), [data]);
  const checks = useMemo(() => buildChecks(data, model, HUB_CONFIG), [data, model]);
  const summary = useMemo(
    () => summarise(model, rangeFor(rangeKey, custom, data.loadedAt)),
    [model, rangeKey, custom, data.loadedAt],
  );
  const problems = checks.filter((check) => check.level === "problem");

  return (
    <div className="space-y-5">
      {data.preview ? (
        <p className="rounded-lg border border-brand/30 bg-brand-soft px-4 py-3 text-sm text-charcoal">
          <strong className="font-semibold">Preview with made-up leads.</strong> This page is not connected to Zoho. Open it from
          its tab in Zoho CRM to see real data.
        </p>
      ) : null}
      {problems.length > 0 && tab !== "setup" ? (
        <p className="rounded-lg border border-bad/30 bg-bad-soft px-4 py-3 text-sm text-bad">
          <strong className="font-semibold">These figures can&apos;t be relied on yet.</strong> {problems[0].title}
          {problems.length > 1 ? `, and ${problems.length - 1} more` : ""}. See the Setup check tab.
        </p>
      ) : null}

      {tab !== "setup" ? (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm font-medium text-charcoal">
            Leads received
            <select
              value={rangeKey}
              onChange={(event) => setPeriod({ ...period, key: event.target.value as RangeKey })}
              className={inputClass}
            >
              {RANGE_OPTIONS.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          {rangeKey === "custom" ? (
            <>
              <label className="flex items-center gap-2 text-sm text-body">
                From
                <input
                  type="date"
                  value={custom.from}
                  onChange={(event) => setPeriod({ ...period, from: event.target.value })}
                  className={inputClass}
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-body">
                To
                <input
                  type="date"
                  value={custom.to}
                  onChange={(event) => setPeriod({ ...period, to: event.target.value })}
                  className={inputClass}
                />
              </label>
            </>
          ) : null}
        </div>
      ) : null}

      {tab === "overview" ? (
        <Overview
          summary={summary}
          courseFieldFound={model.diagnostics.courseField != null}
          smallSampleBelow={HUB_CONFIG.smallSampleBelow}
        />
      ) : null}
      {tab === "leads" ? <LeadsView leads={summary.leads} data={data} /> : null}
      {tab === "setup" ? <SetupCheck checks={checks} diagnostics={model.diagnostics} /> : null}
    </div>
  );
}

export function SalesHub() {
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [tab, setTab] = useState<Tab>("overview");
  // Kept here so the chosen period survives a refresh.
  const [period, setPeriod] = useState<Period>({ key: "90", from: "", to: "" });

  const load = useCallback(() => {
    setStatus({ kind: "loading" });
    loadHubData(HUB_CONFIG).then(
      (data) => setStatus({ kind: "ready", data }),
      (error) => setStatus({ kind: "error", message: describeError(error) }),
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="min-h-dvh">
      <header className="bg-navy text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 pt-4 pb-3">
          <div className="flex items-baseline gap-3">
            {/* The UniCourse logo goes here once supplied. */}
            <span className="font-display text-lg font-extrabold tracking-tight">UniCourse</span>
            <span className="font-display text-lg font-semibold text-brand">Sales Hub</span>
          </div>
          <div className="flex items-center gap-4 text-sm text-white/70">
            {status.kind === "ready" ? (
              <span>
                Updated {fmtTime(status.data.loadedAt)}
                {status.data.userName ? ` · ${status.data.userName}` : ""}
              </span>
            ) : null}
            <button
              type="button"
              onClick={load}
              disabled={status.kind === "loading"}
              className="rounded-lg border border-white/25 px-3 py-1.5 font-medium text-white hover:bg-white/10 disabled:opacity-50"
            >
              {status.kind === "loading" ? "Loading…" : "Refresh"}
            </button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-7xl gap-1 px-6" aria-label="Sales Hub sections">
          {TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-current={tab === item.key ? "page" : undefined}
              onClick={() => setTab(item.key)}
              className={`-mb-px border-b-[3px] px-3 py-2.5 text-sm font-semibold ${
                tab === item.key ? "border-brand text-white" : "border-transparent text-white/65 hover:text-white"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-6">
        {status.kind === "loading" ? (
          <p className="py-24 text-center text-sm text-mute" role="status">
            Loading leads…
          </p>
        ) : null}
        {status.kind === "error" ? (
          <div className="mx-auto max-w-lg rounded-xl border border-bad/30 bg-white p-6 text-center" role="alert">
            <h1 className="font-display text-lg font-bold text-navy">The leads could not be loaded</h1>
            <p className="mt-2 text-sm break-words">{status.message}</p>
            <button
              type="button"
              onClick={load}
              className="mt-4 rounded-lg bg-brand-strong px-4 py-2 text-sm font-semibold text-white hover:bg-[#bf3a17]"
            >
              Try again
            </button>
          </div>
        ) : null}
        {status.kind === "ready" ? <Ready data={status.data} tab={tab} period={period} setPeriod={setPeriod} /> : null}
      </main>
    </div>
  );
}
