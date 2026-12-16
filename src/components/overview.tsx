import { fmtDate, num, pct } from "@/lib/format";
import type { GroupStat, Lead, SourceRow, Summary, TaskSummary } from "@/lib/logic";
import { LeadSources } from "./lead-sources";
import { TaskTable, TeamTasksTable } from "./tasks";
import { Bar, EmptyNote, FunnelCells, FunnelHead, Kpi, Panel, PersonName } from "./ui";

const TASKS_ON_OVERVIEW = 6;

/** Groups ranked best to worst, with their figures alongside: the funnel, or leads, conversions and rate. */
function RankTable({
  nameHeader,
  rows,
  funnel,
  smallSampleBelow,
  onPick,
  empty = "No leads were received in this period.",
}: {
  nameHeader: string;
  rows: (GroupStat & { id?: string })[];
  funnel: boolean;
  smallSampleBelow: number;
  onPick?: (id: string) => void;
  empty?: string;
}) {
  if (rows.length === 0) return <EmptyNote>{empty}</EmptyNote>;
  const topRate = Math.max(...rows.map((row) => row.rate));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-mute">
            <th className="w-10 py-2.5 pl-5 align-bottom font-medium">#</th>
            <th className="py-2.5 align-bottom font-medium">{nameHeader}</th>
            <FunnelHead funnel={funnel} />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.id || row.key} className="border-b border-line last:border-0">
              <td className="py-3 pl-5 text-mute tabular-nums">{index + 1}</td>
              <td className="py-3 pr-3 font-medium text-navy">
                <PersonName name={row.key} onPick={onPick && row.id ? () => onPick(row.id!) : undefined} />
                {row.leads < smallSampleBelow ? (
                  <span className="ml-2 rounded bg-panel px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-mute">
                    small sample
                  </span>
                ) : null}
              </td>
              <FunnelCells stat={row} funnel={funnel} topRate={topRate} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function tasksHint(tasks: TaskSummary): string {
  return `${num(tasks.overdue)} overdue · ${num(tasks.today)} due today · ${num(tasks.open)} open`;
}

export function Overview({
  summary,
  funnel,
  funnelFrom,
  tasks,
  whole,
  preview,
  tasksUnavailable,
  courseFieldFound,
  smallSampleBelow,
  teamIds,
  sourceRows,
  otherSource,
  applicationSource,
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
  /**
   * True to show leads, applications and sales. False for a period that starts
   * before the application step was recorded, which is shown as it always
   * was: leads, conversions and the conversion rate.
   */
  funnel: boolean;
  /** The first day the application step is counted from, when there is one. */
  funnelFrom: Date | null;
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
  /**
   * Name of the application form's row when it has one of its own, or "". Its
   * leads came in as applications, so lead to application is shown as N/A.
   */
  applicationSource: string;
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
      funnel={funnel}
      pinned={applicationSource}
    />
  );

  const courses = (
    <Panel title={funnel ? "Sales by course" : "Conversions by course"} hint="Course taken from the application">
      {!courseFieldFound ? (
        <EmptyNote>No course field was found in the CRM.</EmptyNote>
      ) : summary.byCourse.length === 0 ? (
        <EmptyNote>
          {funnel
            ? "None of the leads received in this period have become a sale yet."
            : "None of the leads received in this period have converted yet."}
        </EmptyNote>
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
                Sales enquiries created in this period. A repeat enquiry from the same person counts as another lead. An
                applicant with no sales enquiry counts as one lead.
              </span>
              <span className="block">
                <strong className="font-semibold text-navy">Example:</strong> Jo enquires on 3 November and again on 20
                November. That is two leads received in November.
              </span>
            </>
          }
        />
        {funnel ? (
          <FunnelKpis summary={summary} alreadyApplied={applicationSource !== "" && source === applicationSource} />
        ) : (
          <ClassicKpis summary={summary} />
        )}
      </div>

      {whole ? (
        <>
          <div className="grid gap-5 xl:grid-cols-2">
            {sources}
            <Panel
              title="Team ranked"
              hint={`By lead owner and call taker, best ${funnel ? "lead → application" : "conversion"} rate first`}
            >
              <RankTable
                nameHeader="Team member"
                rows={teamRows}
                funnel={funnel}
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
                          {num(row.leads)} {row.leads === 1 ? "lead" : "leads"} ·{" "}
                          {funnel
                            ? `${num(row.applications)} ${row.applications === 1 ? "application" : "applications"} · ${num(
                                row.conversions,
                              )} ${row.conversions === 1 ? "sale" : "sales"}`
                            : `${num(row.conversions)} ${row.conversions === 1 ? "conversion" : "conversions"}`}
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
        Leads received follow the enquiry Created Time in the chosen period.{" "}
        {funnel ? (
          <>
            Applications are those same leads where the person is at any state on the Admissions Blueprint, whenever that
            happened. Sales are the applications that have reached Preparing Enrolment Contract or beyond, or a lead
            matched to the historic student list. A sale is still counted as an application, so lead → application does
            not fall when an application becomes a sale. Leads received = applications + repeat enquiries + still open,
            and every row of Lead sources{whole ? " and Team ranked" : ""} is counted the same way. An applicant with no
            matching sales enquiry counts as one lead and one application, on the date they applied.
          </>
        ) : (
          <>
            Conversions are those same leads that have converted, whenever that happened: the person has reached Preparing
            Enrolment Contract or beyond on the Admissions Blueprint, or is on the historic student list. So leads received
            = conversions + repeat enquiries + still open, and every row of Lead sources{whole ? " and Team ranked" : ""}{" "}
            is counted the same way.
            {funnelFrom
              ? ` The application step is only recorded for leads received from ${fmtDate(funnelFrom)}, so choose a period starting on or after that date to see lead → application and application → sale.`
              : ""}
          </>
        )}{" "}
        A lead counts for its owner and for the person selected to take the call
        {whole ? ", so one lead can count for two people in Team ranked; the overview totals count it once" : ""}. Task figures
        are as things stand now{source ? " and are not limited to the chosen lead source" : ""}.
      </p>
    </div>
  );
}

/**
 * The headline figures for the funnel: applications with the lead to
 * application rate, sales with the application to sale rate, and the leads
 * with no application.
 */
function FunnelKpis({
  summary,
  alreadyApplied,
}: {
  summary: Summary;
  /** True when the page is limited to the application form, whose leads came in as applications. */
  alreadyApplied: boolean;
}) {
  return (
    <>
        <Kpi
          label="Applications"
          value={num(summary.applications)}
          rate={alreadyApplied ? "N/A" : pct(summary.applicationRate, summary.total)}
          note={
            alreadyApplied
              ? "Lead → application does not apply: these came in as applications"
              : "Lead → application: applications ÷ leads received"
          }
          tone="text-brand-strong"
          info={
            <>
              <span className="block">
                Leads received in this period where the person is at any state on the Admissions Blueprint. An application
                that has gone on to be a sale is still counted here, so this figure does not fall when it does. Each
                person counts once, against their first enquiry.
              </span>
              <span className="block">
                <strong className="font-semibold text-navy">Example:</strong> 100 leads received in the month and 20 of
                them have applied. 20 ÷ 100 = 20.0%. Eight of the 20 then become sales: still 20 applications, 20.0%.
              </span>
              <span className="block">A recent period&apos;s figure grows as more of its leads apply.</span>
            </>
          }
        />
        <Kpi
          label="Sales"
          value={num(summary.conversions)}
          rate={pct(summary.saleRate, summary.applications)}
          note="Application → sale: sales ÷ applications"
          tone="text-good"
          info={
            <>
              <span className="block">
                Applications that have reached Preparing Enrolment Contract, Pending Applicant To Sign, Totara Setting Up
                or Enrole/Finished Admissions Process on the Admissions Blueprint. A lead matched to the historic student
                list is also a sale.
              </span>
              <span className="block">
                <strong className="font-semibold text-navy">Example:</strong> 20 applications, 8 of them at Totara Setting
                Up. 8 ÷ 20 = 40.0%.
              </span>
            </>
          }
        />
        <Kpi
          label="Still open"
          value={num(summary.open)}
          note="No application yet"
          tone="text-navy"
          info={
            <>
              <span className="block">
                Leads received in this period that have not applied and are not a repeat enquiry.
              </span>
              <span className="block">
                <strong className="font-semibold text-navy">Example:</strong> 85 leads received, 5 of them have applied
                and 3 are repeat enquiries. 85 − 5 − 3 = 77 still open.
              </span>
            </>
          }
        />
    </>
  );
}

/**
 * The headline figures for a period that starts before the application step
 * was recorded, as they have always been shown: conversions, the conversion
 * rate and the leads not converted.
 */
function ClassicKpis({ summary }: { summary: Summary }) {
  // Leads with an application that is not a sale yet are not converted, so they count as still open here.
  const stillOpen = summary.total - summary.conversions - summary.duplicates;
  return (
    <>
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
        value={num(stillOpen)}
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
    </>
  );
}
