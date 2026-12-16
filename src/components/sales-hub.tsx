"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import logo from "@/assets/unicourse-logo.png";
import { HUB_CONFIG } from "@/config/hub";
import { buildChecks } from "@/lib/checks";
import { describeRange, fmtTime, rangeFor, type CustomRange, type RangeKey } from "@/lib/format";
import { sampleHistoricStudents } from "@/lib/demo";
import { loadHistoricStudents } from "@/lib/historic";
import {
  buildModel,
  buildTasks,
  courseSelectStart,
  funnelShownSources,
  funnelStart,
  resolveAccess,
  salesTeam,
  showsFunnel,
  sourceBreakdown,
  sourceOptions,
  sourcePartLeads,
  sourceTable,
  summarise,
  summariseTasks,
  type Access,
} from "@/lib/logic";
import type { HubData, Viewer } from "@/lib/types";
import { describeError, HubLoadError, loadHubData } from "@/lib/zoho";
import { CalendarView } from "./calendar";
import { LeadsView } from "./leads";
import { Overview } from "./overview";
import { PeriodPicker } from "./period-picker";
import { SetupCheck } from "./setup-check";
import { TasksView } from "./tasks";
import { inputClass } from "./ui";

type Failure = { title: string; message: string; steps: string[]; detail: string };
type Status = { kind: "loading" } | ({ kind: "error" } & Failure) | { kind: "ready"; data: HubData };

function failureFrom(error: unknown): Failure {
  if (error instanceof HubLoadError) {
    return { title: error.title, message: error.message, steps: error.steps, detail: error.detail };
  }
  return { title: "The leads could not be loaded", message: describeError(error), steps: [], detail: "" };
}
type Tab = "overview" | "leads" | "tasks" | "calendar" | "setup";

/** The Setup check shows company-wide totals, so only the company view gets it. */
const TABS: { key: Tab; label: string; companyOnly?: boolean }[] = [
  { key: "overview", label: "Overview" },
  { key: "leads", label: "Leads" },
  { key: "tasks", label: "Tasks" },
  { key: "calendar", label: "Calendar" },
  { key: "setup", label: "Setup check", companyOnly: true },
];

const WHOLE_COMPANY = "";

function Ready({
  data,
  viewer,
  access,
  tab,
  setTab,
  period,
  setPeriod,
  customRange,
  setCustomRange,
  personId,
  setPersonId,
  source,
  setSource,
  setPreviewAs,
  onDataChange,
}: {
  data: HubData;
  viewer: Viewer | null;
  access: Access;
  tab: Tab;
  setTab: (tab: Tab) => void;
  period: RangeKey;
  setPeriod: (period: RangeKey) => void;
  customRange: CustomRange | null;
  setCustomRange: (range: CustomRange) => void;
  personId: string;
  setPersonId: (id: string) => void;
  /** The lead source picked in the Lead sources table; null is every source. */
  source: string | null;
  setSource: (source: string | null) => void;
  setPreviewAs: (id: string) => void;
  onDataChange: (next: Pick<HubData, "records" | "availability">) => void;
}) {
  const historic = useMemo(
    () => (data.preview ? sampleHistoricStudents(data.records) : loadHistoricStudents().students),
    [data],
  );
  const model = useMemo(
    () =>
      buildModel({
        config: HUB_CONFIG,
        fields: data.fields,
        records: data.records,
        viewer,
        historic,
        views: data.views,
      }),
    [data, viewer, historic],
  );
  const allTasks = useMemo(() => buildTasks(data.tasks, HUB_CONFIG, data.loadedAt), [data]);
  const team = useMemo(() => salesTeam(model.people, allTasks, viewer, HUB_CONFIG.team), [model, allTasks, viewer]);
  const { people } = team;
  const teamIds = useMemo(() => new Set(people.map((person) => person.id)), [people]);
  const checks = useMemo(() => buildChecks(data, model, HUB_CONFIG, viewer, team), [data, model, viewer, team]);
  const range = useMemo(() => rangeFor(period, data.loadedAt, customRange), [period, data.loadedAt, customRange]);

  const company = access.level === "company";
  // The company view covers the sales team's tasks. Anyone else sees the tasks
  // they own, whether or not they are listed as part of the team.
  const tasks = company ? team.tasks : allTasks;
  // The company view can pick one person; everyone else is fixed to themselves.
  const picked = company ? (people.find((person) => person.id === personId) ?? null) : null;
  const scopeId = company ? (picked?.id ?? null) : (viewer?.id ?? "");
  const whole = company && !picked;

  // A period that starts once the application step is recorded is shown as leads,
  // applications and sales; an earlier one as leads and conversions, as before.
  const funnel = showsFunnel(range, HUB_CONFIG);
  const rankBy = funnel ? "application" : "sale";
  // With the funnel, the application form has a row of its own, first in the table.
  const applicationSource = funnel && HUB_CONFIG.shownSources.length > 0 ? HUB_CONFIG.applicationSourceName : "";

  // Leads count for their owner and their call taker; tasks for their owner.
  const overall = useMemo(() => summarise(model, range, scopeId, null, rankBy), [model, range, scopeId, rankBy]);
  // Every source these leads have come from, so one that sent nothing in this period is still listed.
  const sourceRows = useMemo(
    () =>
      sourceTable(overall.bySource, sourceOptions(model, range, scopeId, funnel), {
        shown: funnel ? funnelShownSources(HUB_CONFIG) : HUB_CONFIG.shownSources,
        other: HUB_CONFIG.otherSourcesName,
        first: applicationSource,
      }),
    [overall, model, range, scopeId, funnel, applicationSource],
  );
  // A source picked in the Lead sources table limits the figures and the Leads tab to its leads.
  const sourceKey = source != null && sourceRows.some((row) => row.key === source) ? source : null;
  const summary = useMemo(
    () => (sourceKey == null ? overall : summarise(model, range, scopeId, sourceKey, rankBy)),
    [overall, model, range, scopeId, sourceKey, rankBy],
  );
  // What the "Other" row is made of, listed under it when it is picked.
  const otherSource = HUB_CONFIG.shownSources.length > 0 ? HUB_CONFIG.otherSourcesName : "";
  const otherParts = useMemo(
    () => (otherSource ? sourceBreakdown(model, range, scopeId, otherSource, funnel) : []),
    [model, range, scopeId, otherSource, funnel],
  );
  const otherLeads = useMemo(
    () => (otherSource ? sourcePartLeads(model, range, scopeId, otherSource, null, funnel) : []),
    [model, range, scopeId, otherSource, funnel],
  );
  const taskSummary = useMemo(() => summariseTasks(tasks, range, scopeId), [tasks, range, scopeId]);
  const problems = checks.filter((check) => check.level === "problem");
  const tasksUnavailable = data.tasksError != null && data.tasks.length === 0 ? data.tasksError : null;

  const previewBanner = data.preview ? (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-lg border border-brand/30 bg-brand-soft px-4 py-3 text-sm text-charcoal">
      <p>
        <strong className="font-semibold">Preview with made-up leads, tasks and figures.</strong> The names are the real
        team; the numbers beside them are not theirs. Open this page from its tab in Zoho CRM to see real data.
      </p>
      <label className="flex items-center gap-2 font-medium">
        Preview as
        <select value={viewer?.id ?? ""} onChange={(event) => setPreviewAs(event.target.value)} className={inputClass}>
          {data.previewViewers.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name} ({option.roleName})
            </option>
          ))}
        </select>
      </label>
    </div>
  ) : null;

  if (!viewer) {
    return (
      <div className="space-y-5">
        {previewBanner}
        <div className="mx-auto max-w-lg rounded-xl border border-bad/30 bg-white p-6 text-center" role="alert">
          <h1 className="font-display text-lg font-bold text-navy">Zoho did not say who is signed in</h1>
          <p className="mt-2 text-sm">
            Without that the hub can&apos;t tell whose leads and tasks to show, so it is showing none. Press Refresh; if it keeps
            happening, tell your CRM administrator.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {previewBanner}
      {problems.length > 0 && tab !== "setup" ? (
        <p className="rounded-lg border border-bad/30 bg-bad-soft px-4 py-3 text-sm text-bad">
          <strong className="font-semibold">These figures can&apos;t be relied on yet.</strong> {problems[0].title}
          {problems.length > 1 ? `, and ${problems.length - 1} more` : ""}.{" "}
          {company ? "See the Setup check tab." : "Tell your CRM administrator, who can see the detail in the Setup check tab."}
        </p>
      ) : null}

      {tab !== "setup" && tab !== "calendar" ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          {company ? (
            <label className="flex items-center gap-2 text-sm font-medium text-charcoal">
              Showing
              <select value={picked?.id ?? WHOLE_COMPANY} onChange={(event) => setPersonId(event.target.value)} className={inputClass}>
                <option value={WHOLE_COMPANY}>Sales team overview</option>
                {people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="font-display text-base font-bold text-navy">Your leads and tasks</p>
          )}
          <div className="flex items-center gap-2 text-sm font-medium text-charcoal">
            <span id="period-label">Period</span>
            <PeriodPicker
              period={period}
              custom={customRange}
              onPeriod={setPeriod}
              onCustom={(next) => {
                setCustomRange(next);
                setPeriod("custom");
              }}
            />
          </div>
          <p className="text-sm text-mute">
            {tab === "tasks" ? "Tasks completed" : "Leads received"}: {describeRange(period, range, customRange)}
          </p>
        </div>
      ) : null}

      {tab === "calendar" ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          {company ? (
            <label className="flex items-center gap-2 text-sm font-medium text-charcoal">
              Showing
              <select value={picked?.id ?? WHOLE_COMPANY} onChange={(event) => setPersonId(event.target.value)} className={inputClass}>
                <option value={WHOLE_COMPANY}>Whole team</option>
                {people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="font-display text-base font-bold text-navy">Your call calendar</p>
          )}
        </div>
      ) : null}

      {tab === "overview" ? (
        <Overview
          summary={summary}
          funnel={funnel}
          funnelFrom={funnelStart(HUB_CONFIG)}
          courseSelectFrom={courseSelectStart(HUB_CONFIG)}
          tasks={taskSummary}
          whole={whole}
          preview={data.preview}
          tasksUnavailable={tasksUnavailable != null}
          courseFieldFound={
            model.diagnostics.courseField != null || model.diagnostics.courseSelect.courseApi !== ""
          }
          smallSampleBelow={HUB_CONFIG.smallSampleBelow}
          teamIds={teamIds}
          sourceRows={sourceRows}
          otherSource={otherSource}
          applicationSource={applicationSource}
          otherParts={otherParts}
          otherLeads={otherLeads}
          source={sourceKey}
          onPickSource={setSource}
          onShowAllTime={period === "all" ? undefined : () => setPeriod("all")}
          onPickPerson={company ? setPersonId : undefined}
          onShowTasks={() => setTab("tasks")}
        />
      ) : null}
      {tab === "leads" ? (
        <LeadsView leads={summary.leads} data={data} source={sourceKey} onClearSource={() => setSource(null)} />
      ) : null}
      {tab === "tasks" ? (
        <TasksView
          summary={taskSummary}
          whole={whole}
          preview={data.preview}
          unavailable={tasksUnavailable}
          onPickPerson={company ? setPersonId : undefined}
        />
      ) : null}
      {tab === "calendar" ? (
        <CalendarView
          data={data}
          model={model}
          people={people}
          access={access}
          scopeId={scopeId}
          onDataChange={onDataChange}
        />
      ) : null}
      {tab === "setup" ? <SetupCheck checks={checks} diagnostics={model.diagnostics} /> : null}

      <p className="border-t border-line pt-4 text-xs text-mute">
        {data.preview ? "Previewing as" : "Signed in as"} {viewer.name || viewer.email}
        {viewer.roleName ? ` (Zoho role: ${viewer.roleName})` : ""}.{" "}
        {company
          ? "You can see the sales team overview and each member of the sales team."
          : "You see the leads you own or were selected to take the call for, and the tasks you own."}
      </p>
    </div>
  );
}

export function SalesHub() {
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [tab, setTab] = useState<Tab>("overview");
  // Kept here so the choices survive a refresh.
  const [period, setPeriod] = useState<RangeKey>("month");
  const [customRange, setCustomRange] = useState<CustomRange | null>(null);
  const [personId, setPersonId] = useState(WHOLE_COMPANY);
  const [source, setSource] = useState<string | null>(null);
  const [previewAs, setPreviewAs] = useState("");

  const load = useCallback(() => {
    setStatus({ kind: "loading" });
    loadHubData(HUB_CONFIG).then(
      (data) => setStatus({ kind: "ready", data }),
      (error) => setStatus({ kind: "error", ...failureFrom(error) }),
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const data = status.kind === "ready" ? status.data : null;
  // Inside Zoho the viewer is whoever is signed in. Only the preview can switch.
  const viewer = !data
    ? null
    : data.preview
      ? (data.previewViewers.find((option) => option.id === previewAs) ?? data.previewViewers[0] ?? null)
      : data.viewer;
  const access = useMemo(() => resolveAccess(viewer, HUB_CONFIG), [viewer]);
  const tabs = TABS.filter((item) => !item.companyOnly || access.level === "company");
  const activeTab = tabs.some((item) => item.key === tab) ? tab : "overview";

  return (
    <div className="min-h-dvh">
      <header className="bg-navy text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 pt-4 pb-3">
          <div className="flex items-center gap-3">
            <Image src={logo} alt="UniCourse" priority className="h-8 w-auto" />
            <span className="h-5 w-px bg-white/25" aria-hidden="true" />
            <span className="font-display text-lg font-semibold">Sales Hub</span>
          </div>
          <div className="flex items-center gap-4 text-sm text-white/70">
            {data ? (
              <span>
                Updated {fmtTime(data.loadedAt)}
                {viewer?.name ? ` · ${viewer.name}` : ""}
              </span>
            ) : null}
            <button
              type="button"
              onClick={status.kind === "error" ? () => window.location.reload() : load}
              disabled={status.kind === "loading"}
              className="rounded-lg border border-white/25 px-3 py-1.5 font-medium text-white hover:bg-white/10 disabled:opacity-50"
            >
              {status.kind === "loading" ? "Loading…" : "Refresh"}
            </button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-7xl gap-1 px-6" aria-label="Sales Hub sections">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-current={activeTab === item.key ? "page" : undefined}
              onClick={() => setTab(item.key)}
              className={`-mb-px border-b-[3px] px-3 py-2.5 text-sm font-semibold ${
                activeTab === item.key ? "border-brand text-white" : "border-transparent text-white/65 hover:text-white"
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
            Loading leads and tasks…
          </p>
        ) : null}
        {status.kind === "error" ? (
          <div className="mx-auto max-w-2xl rounded-xl border border-bad/30 bg-white p-6" role="alert">
            <h1 className="font-display text-lg font-bold text-navy">{status.title}</h1>
            <p className="mt-2 text-sm break-words">{status.message}</p>
            {status.steps.length > 0 ? (
              <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm break-words text-charcoal">
                {status.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            ) : null}
            {/* A full reload, because Zoho's connection script only tries to connect once per page load. */}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-lg bg-brand-strong px-4 py-2 text-sm font-semibold text-white hover:bg-[#bf3a17]"
            >
              Try again
            </button>
            {status.detail ? <p className="mt-4 border-t border-line pt-3 text-xs break-words text-mute">{status.detail}</p> : null}
          </div>
        ) : null}
        {data ? (
          <Ready
            data={data}
            viewer={viewer}
            access={access}
            tab={activeTab}
            setTab={setTab}
            period={period}
            setPeriod={setPeriod}
            customRange={customRange}
            setCustomRange={setCustomRange}
            personId={personId}
            setPersonId={setPersonId}
            source={source}
            setSource={setSource}
            setPreviewAs={setPreviewAs}
            onDataChange={(next) =>
              setStatus((current) =>
                current.kind === "ready" ? { kind: "ready", data: { ...current.data, ...next } } : current,
              )
            }
          />
        ) : null}
      </main>
    </div>
  );
}
