"use client";

import { useState } from "react";
import { HUB_CONFIG } from "@/config/hub";
import { fmtDate, num } from "@/lib/format";
import type { OwnerTaskStat, Task, TaskState, TaskSummary } from "@/lib/logic";
import { openInZoho } from "@/lib/zoho";
import { EmptyNote, Kpi, Panel, PersonName } from "./ui";

const PAGE_SIZE = 50;

const STATE_STYLE: Record<TaskState, { label: string; className: string }> = {
  overdue: { label: "Overdue", className: "bg-bad-soft text-bad" },
  today: { label: "Due today", className: "bg-brand-soft text-brand-strong" },
  upcoming: { label: "Upcoming", className: "bg-panel text-body" },
  undated: { label: "No due date", className: "bg-panel text-body" },
  done: { label: "Completed", className: "bg-good-soft text-good-strong" },
};

type Filter = "open" | "overdue" | "today" | "completed";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "open", label: "All open" },
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Due today" },
  { key: "completed", label: "Completed" },
];

export function TaskStateBadge({ state }: { state: TaskState }) {
  const style = STATE_STYLE[state];
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${style.className}`}>
      {style.label}
    </span>
  );
}

/** Each team member's task counts, most overdue first. */
export function TeamTasksTable({ rows, onPick }: { rows: OwnerTaskStat[]; onPick?: (id: string) => void }) {
  if (rows.length === 0) return <EmptyNote>No open tasks, and none completed in this period.</EmptyNote>;
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-line text-left text-xs text-mute">
          <th className="py-2.5 pl-5 font-medium">Team member</th>
          <th className="py-2.5 pr-4 text-right font-medium">Open</th>
          <th className="py-2.5 pr-4 text-right font-medium">Overdue</th>
          <th className="py-2.5 pr-4 text-right font-medium">Due today</th>
          <th className="py-2.5 pr-5 text-right font-medium">Completed</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id || row.key} className="border-b border-line last:border-0">
            <td className="py-3 pr-3 pl-5 font-medium text-navy">
              <PersonName name={row.key} onPick={onPick && row.id ? () => onPick(row.id) : undefined} />
            </td>
            <td className="py-3 pr-4 text-right tabular-nums">{num(row.open)}</td>
            <td className={`py-3 pr-4 text-right tabular-nums ${row.overdue > 0 ? "font-semibold text-bad" : ""}`}>
              {num(row.overdue)}
            </td>
            <td className="py-3 pr-4 text-right tabular-nums">{num(row.today)}</td>
            <td className="py-3 pr-5 text-right tabular-nums">{num(row.completed)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Task rows. The subject opens the task in Zoho, where it can be edited or completed. */
export function TaskTable({ tasks, showOwner, preview }: { tasks: Task[]; showOwner: boolean; preview: boolean }) {
  return (
    <table className="w-full min-w-[44rem] text-sm">
      <thead>
        <tr className="border-b border-line text-left text-xs text-mute">
          <th className="py-2.5 pl-5 font-medium">Task</th>
          <th className="py-2.5 font-medium">About</th>
          {showOwner ? <th className="py-2.5 font-medium">Owner</th> : null}
          <th className="py-2.5 font-medium">Due</th>
          <th className="py-2.5 font-medium">Priority</th>
          <th className="py-2.5 pr-5 font-medium">Status</th>
        </tr>
      </thead>
      <tbody>
        {tasks.map((task) => (
          <tr key={task.id} className="border-b border-line last:border-0 hover:bg-panel/60">
            <td className="py-2.5 pr-3 pl-5 font-semibold text-navy">
              {preview ? (
                task.subject
              ) : (
                <button
                  type="button"
                  onClick={() => openInZoho(HUB_CONFIG.tasks.module, task.id)}
                  title="Open this task in Zoho"
                  className="text-left font-semibold underline-offset-2 hover:text-brand-strong hover:underline"
                >
                  {task.subject}
                </button>
              )}
            </td>
            <td className="max-w-[14rem] truncate py-2.5 pr-3" title={task.relatedTo}>
              {task.relatedTo || "–"}
            </td>
            {showOwner ? <td className="py-2.5 pr-3">{task.owner || "–"}</td> : null}
            <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums">{fmtDate(task.due)}</td>
            <td className="py-2.5 pr-3">{task.priority || "–"}</td>
            <td className="py-2.5 pr-5">
              <div className="flex flex-wrap items-center gap-2">
                <TaskStateBadge state={task.state} />
                {task.state !== "done" && task.status ? <span className="text-xs text-mute">{task.status}</span> : null}
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function TasksView({
  summary,
  whole,
  preview,
  unavailable,
  onPickPerson,
}: {
  summary: TaskSummary;
  /** True when showing the whole company rather than one person. */
  whole: boolean;
  preview: boolean;
  /** Why tasks could not be loaded, when they could not. */
  unavailable: string | null;
  onPickPerson?: (id: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>("open");
  const [shown, setShown] = useState(PAGE_SIZE);

  if (unavailable) {
    return (
      <Panel title="Tasks">
        <EmptyNote>Tasks could not be loaded from Zoho ({unavailable}). Lead figures are not affected.</EmptyNote>
      </Panel>
    );
  }

  const list =
    filter === "completed"
      ? summary.completedTasks
      : filter === "open"
        ? summary.openTasks
        : summary.openTasks.filter((task) => task.state === filter);
  const visible = list.slice(0, shown);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Open tasks" value={num(summary.open)} note="Not completed yet" tone="text-navy" />
        <Kpi
          label="Overdue"
          value={num(summary.overdue)}
          note="Due before today and still open"
          tone={summary.overdue > 0 ? "text-bad" : "text-navy"}
        />
        <Kpi label="Due today" value={num(summary.today)} note="Still open" tone="text-brand-strong" />
        <Kpi label="Completed" value={num(summary.completed)} note="Finished in the chosen period" tone="text-good" />
      </div>

      {whole ? (
        <Panel title="Tasks by team member" hint="Most overdue first">
          <TeamTasksTable rows={summary.byOwner} onPick={onPickPerson} />
        </Panel>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg border border-line bg-white p-0.5" role="group" aria-label="Filter tasks">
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
        <p className="ml-auto text-sm text-mute tabular-nums">
          {num(list.length)} {list.length === 1 ? "task" : "tasks"}
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        {list.length === 0 ? (
          <EmptyNote>{filter === "completed" ? "No tasks were completed in this period." : "No tasks here."}</EmptyNote>
        ) : (
          <TaskTable tasks={visible} showOwner={whole} preview={preview} />
        )}
      </div>

      {list.length > shown ? (
        <div className="text-center">
          <button
            type="button"
            onClick={() => setShown(shown + PAGE_SIZE)}
            className="rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium text-charcoal hover:bg-panel"
          >
            Show {Math.min(PAGE_SIZE, list.length - shown)} more
          </button>
        </div>
      ) : null}

      <p className="text-xs text-mute">
        Open, overdue and due today are as things stand now. Completed counts tasks finished in the chosen period. Tasks are
        changed and completed in Zoho as usual.
      </p>
    </div>
  );
}
