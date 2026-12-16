import { num, pct } from "@/lib/format";
import type { GroupStat, Lead, SourceRow, Summary, TaskSummary } from "@/lib/logic";
import { LeadSources } from "./lead-sources";
import { TaskTable, TeamTasksTable } from "./tasks";
import { Bar, EmptyNote, Kpi, Panel, PersonName } from "./ui";

const TASKS_ON_OVERVIEW = 6;

/** Groups ranked best to worst by conversion rate, with lead counts alongside. */
function RankTable({
  nameHeader,
  rows,
  smallSampleBelow,
  onPick,
  empty = "No leads were received in this period.",
}: {
  nameHeader: string;
  rows: (GroupStat & { id?: string })[];
  smallSampleBelow: number;
  onPick?: (id: string) => void;
  empty?: string;
}) {
  if (rows.length === 0) return <EmptyNote>{empty}</EmptyNote>;
  const topRate = Math.max(...rows.map((row) => row.rate));
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-line text-left text-xs text-mute">
          <th className="w-10 py-2.5 pl-5 font-medium">#</th>
          <th className="py-2.5 font-medium">{nameHeader}</th>
          <th className="py-2.5 pr-4 text-right font-medium">Leads</th>
          <th className="py-2.5 pr-4 text-right font-medium">Conversions</th>
          <th className="w-40 py-2.5 pr-5 font-medium">Rate</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={row.id || row.key} className="border-b border-line last:border-0">
            <td className="py-3 pl-5 text-mute tabular-nums">{index + 1}</td>
            <td className="py-3 pr-3 font-medium text-navy">
              <PersonName name={row.key} onPick={onPick && row.id ? () => onPick(row.id!) : undefined} />
              {row.leads < smallSampleBelow ? (
                <span className="ml-2 rounded bg-panel px-1.5 py-0.5 text-[11px] font-medium text-mute">small sample</span>
              ) : null}
            </td>
            <td className="py-3 pr-4 text-right tabular-nums">{num(row.leads)}</td>
            <td className="py-3 pr-4 text-right tabular-nums">{num(row.conversions)}</td>
            <td className="py-3 pr-5">
              <div className="flex items-center gap-2.5">
                <Bar share={topRate > 0 ? row.rate / topRate : 0} />
                <span className="w-12 shrink-0 text-right font-semibold text-navy tabular-nums">{pct(row.rate, row.leads)}</span>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function tasksHint(tasks: TaskSummary): string {
  return `${num(tasks.overdue)} overdue · ${num(tasks.today)} due today · ${num(tasks.open)} open`;
}

export function Overview({
  summary,
  tasks,
  whole,
  preview,
  tasksUnavailable,
  courseFieldFound,
  smallSampleBelow,
  teamIds,
  sourceRows,
  otherSource,
  otherParts,
  otherLeads,
  source,
  onPickSource,
  onShowAllTime,
  onPickPerson,
  onShowTasks,
}: {
  /** Zoho user ids of the sales team. Other lead owners are listed under the ranking, not in it. */
  teamIds: ReadonlySet<string>;
  summary: Summary;
  tasks: TaskSummary;
  /** True when showing the whole company rather than one person. */
  whole: boolean;
  preview: boolean;
  tasksUnavailable: boolean;
  courseFieldFound: boolean;
  smallSampleBelow: number;
  /** Every lead source, whether or not it sent leads in this period. Not limited to the picked source. */
  sourceRows: SourceRow[];
  /** Name of the row that gathers every source not listed on its own, or "" when every source is listed. */
  otherSource: string;
  /** The sources that row is made of, with their own figures. Not limited to the picked source. */
  otherParts: GroupStat[];
  /** The leads counted in that row in this period, newest first. */
  otherLeads: Lead[];
  /** Name of the lead source the figures are limited to, or null for every source. */
  source: string | null;
  onPickSource: (source: string | null) => void;
  /** Switches the period to all time. Left out when it already is. */
  onShowAllTime?: () => void;
  onPickPerson?: (id: string) => void;
  onShowTasks: () => void;
}) {
  const topCourse = Math.max(1, ...summary.byCourse.map((course) => course.conversions));
  const teamRows = summary.byOwner.filter((row) => teamIds.has(row.id));
  const otherRows = summary.byOwner
    .filter((row) => !teamIds.has(row.id))
    .sort((a, b) => b.leads - a.leads || a.key.localeCompare(b.key));

  const sources = (
    <LeadSources
      rows={sourceRows}
      picked={source}
      onPick={onPickSource}
      onShowAllTime={onShowAllTime}
      smallSampleBelow={smallSampleBelow}
      unranked={otherSource}
      unrankedParts={otherParts}
      unrankedLeads={otherLeads}
      pickedLeads={source ? summary.leads : []}
      preview={preview}
    />
  );

  const courses = (
    <Panel title="Conversions by course" hint="Course taken from the application">
      {!courseFieldFound ? (
        <EmptyNote>No course field was found in the CRM.</EmptyNote>
      ) : summary.byCourse.length === 0 ? (
        <EmptyNote>None of the leads received in this period have converted yet.</EmptyNote>
      ) : (
        <ul className="divide-y divide-line">
          {summary.byCourse.map((course) => (
            <li key={course.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_3rem] items-center gap-4 px-5 py-3 text-sm">
              <span className="truncate font-medium text-navy" title={course.key}>
                {course.key}
              </span>
              <Bar share={course.conversions / topCourse} tone="good" />
              <span className="text-right font-semibold text-navy tabular-nums">{num(course.conversions)}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );

  const taskPanel = (
    <Panel title={whole ? "Tasks by team member" : "Tasks"} hint={tasksUnavailable ? undefined : tasksHint(tasks)}>
      {tasksUnavailable ? (
        <EmptyNote>Tasks could not be loaded from Zoho.</EmptyNote>
      ) : whole ? (
        <TeamTasksTable rows={tasks.byOwner} onPick={onPickPerson} />
      ) : tasks.openTasks.length === 0 ? (
        <EmptyNote>No open tasks.</EmptyNote>
      ) : (
        <div className="overflow-x-auto">
          <TaskTable tasks={tasks.openTasks.slice(0, TASKS_ON_OVERVIEW)} showOwner={false} preview={preview} />
        </div>
      )}
      {!tasksUnavailable && (whole || tasks.openTasks.length > 0) ? (
        <div className="border-t border-line px-5 py-3">
          <button type="button" onClick={onShowTasks} className="text-sm font-semibold text-brand-strong hover:underline">
            {whole ? "See every task" : `See all ${num(tasks.open)} open tasks`}
          </button>
        </div>
      ) : null}
    </Panel>
  );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi
          label="Leads received"
          value={num(summary.total)}
          note={
            summary.duplicates > 0
              ? `Includes ${num(summary.duplicates)} repeat ${summary.duplicates === 1 ? "enquiry" : "enquiries"}`
              : source
                ? `Lead source: ${source}`
                : "Leads on the sales layout"
          }
          tone="text-navy"
          info={
            <>
              <span className="block">
                Sales enquiries created in this period. A repeat enquiry from the same person counts as another lead. A
                converted applicant with no sales enquiry counts as one lead.
              </span>
              <span className="block">
                <strong className="font-semibold text-navy">Example:</strong> Jo enquires on 3 November and again on 20
                November. That is two leads received in November.
              </span>
            </>
          }
        />
        <Kpi
          label="Conversions"
          value={num(summary.conversions)}
          note="Of the leads received in this period"
          tone="text-good"
          info={
            <>
              <span className="block">
                Leads received in this period that have converted: the person has reached Preparing Enrolment Contract or
                beyond on the Admissions Blueprint, or is on the historic student list. Each person counts once, against
                their first enquiry.
              </span>
              <span className="block">
                <strong className="font-semibold text-navy">Example:</strong> Jo enquired on 20 September and reached
                Preparing Enrolment Contract in November. Jo is one conversion among September&apos;s leads.
              </span>
              <span className="block">A recent period&apos;s figure grows as more of its leads convert.</span>
            </>
          }
        />
        <Kpi
          label="Conversion rate"
          value={pct(summary.rate, summary.total)}
          note="Conversions ÷ leads received"
          tone="text-brand-strong"
          info={
            <>
              <span className="block">The share of the leads received in this period that have converted.</span>
              <span className="block">
                <strong className="font-semibold text-navy">Example:</strong> 100 leads received in the month, 20 of them
                converted, is 20 ÷ 100 = 20.0%.
              </span>
            </>
          }
        />
        <Kpi
          label="Still open"
          value={num(summary.open)}
          note="Not converted yet"
          tone="text-navy"
          info={
            <>
              <span className="block">
                Leads received in this period that have not converted and are not a repeat enquiry.
              </span>
              <span className="block">
                <strong className="font-semibold text-navy">Example:</strong> 85 leads received, 5 of them converted and 3
                are repeat enquiries. 85 − 5 − 3 = 77 still open.
              </span>
            </>
          }
        />
      </div>

      {whole ? (
        <>
          <div className="grid gap-5 xl:grid-cols-2">
            {sources}
            <Panel title="Team ranked" hint="By lead owner and call taker, best conversion rate first">
              <RankTable
                nameHeader="Team member"
                rows={teamRows}
                smallSampleBelow={smallSampleBelow}
                onPick={onPickPerson}
                empty="The sales team has no leads in this period."
              />
              {otherRows.length > 0 ? (
                <div className="border-t border-line px-5 py-3 text-xs text-mute">
                  <p className="font-medium text-charcoal">Other lead owners, counted in the overview totals</p>
                  <ul className="mt-1.5 space-y-1">
                    {otherRows.map((row) => (
                      <li key={row.id || row.key} className="flex justify-between gap-4">
                        <span className="truncate">{row.key}</span>
                        <span className="shrink-0 tabular-nums">
                          {num(row.leads)} {row.leads === 1 ? "lead" : "leads"} · {num(row.conversions)}{" "}
                          {row.conversions === 1 ? "conversion" : "conversions"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </Panel>
          </div>
          <div className="grid gap-5 xl:grid-cols-2">
            {courses}
            {taskPanel}
          </div>
        </>
      ) : (
        <>
          <div className="grid gap-5 xl:grid-cols-2">
            {sources}
            {courses}
          </div>
          {taskPanel}
        </>
      )}

      <p className="text-xs text-mute">
        Leads received follow the enquiry Created Time in the chosen period. Conversions are those same leads that have
        converted, whenever that happened: the person has reached Preparing Enrolment Contract or beyond on the Admissions
        Blueprint, or is on the historic student list. So leads received = conversions + repeat enquiries + still open,
        and every row of Lead sources{whole ? " and Team ranked" : ""} is counted the same way. When both Blueprint and
        historic match, the Blueprint wins. A converted applicant with no matching sales enquiry counts as one lead and
        one conversion, on the date they applied. A lead counts for
        its owner and for the person selected to take the call
        {whole ? ", so one lead can count for two people in Team ranked; the overview totals count it once" : ""}. Task figures
        are as things stand now{source ? " and are not limited to the chosen lead source" : ""}.
      </p>
    </div>
  );
}
