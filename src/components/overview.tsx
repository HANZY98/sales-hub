import { num, pct } from "@/lib/format";
import type { GroupStat, Summary } from "@/lib/logic";
import { Bar, EmptyNote, Panel } from "./ui";

function Kpi({ label, value, note, tone }: { label: string; value: string; note: string; tone: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-5">
      <p className="text-[13px] font-medium text-body">{label}</p>
      <p className={`mt-2 font-display text-4xl font-extrabold tracking-tight tabular-nums ${tone}`}>{value}</p>
      <p className="mt-1.5 text-xs text-mute">{note}</p>
    </div>
  );
}

/** Groups ranked best to worst by conversion rate, with lead counts alongside. */
function RankTable({ nameHeader, rows, smallSampleBelow }: { nameHeader: string; rows: GroupStat[]; smallSampleBelow: number }) {
  if (rows.length === 0) return <EmptyNote>No leads were received in this period.</EmptyNote>;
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
          <tr key={row.key} className="border-b border-line last:border-0">
            <td className="py-3 pl-5 text-mute tabular-nums">{index + 1}</td>
            <td className="py-3 pr-3 font-medium text-navy">
              {row.key}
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

export function Overview({
  summary,
  courseFieldFound,
  smallSampleBelow,
}: {
  summary: Summary;
  courseFieldFound: boolean;
  smallSampleBelow: number;
}) {
  const topCourse = Math.max(1, ...summary.byCourse.map((course) => course.conversions));

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi
          label="Leads received"
          value={num(summary.total)}
          note={
            summary.duplicates > 0
              ? `Includes ${num(summary.duplicates)} repeat ${summary.duplicates === 1 ? "enquiry" : "enquiries"}`
              : "Info Request and sales leads"
          }
          tone="text-navy"
        />
        <Kpi label="Conversions" value={num(summary.conversions)} note="Reached Pending Applicant To Sign or later" tone="text-good" />
        <Kpi
          label="Conversion rate"
          value={pct(summary.rate, summary.total)}
          note="Conversions out of leads received"
          tone="text-brand-strong"
        />
        <Kpi label="Still open" value={num(summary.open)} note="Not converted yet" tone="text-navy" />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Lead sources" hint="Best to worst by conversion rate">
          <RankTable nameHeader="Source" rows={summary.bySource} smallSampleBelow={smallSampleBelow} />
        </Panel>
        <Panel title="Team" hint="By lead owner">
          <RankTable nameHeader="Team member" rows={summary.byOwner} smallSampleBelow={smallSampleBelow} />
        </Panel>
      </div>

      <Panel title="Conversions by course" hint="Course taken from the application">
        {!courseFieldFound ? (
          <EmptyNote>No course field was found in the CRM. See the Setup check tab.</EmptyNote>
        ) : summary.byCourse.length === 0 ? (
          <EmptyNote>No conversions in this period.</EmptyNote>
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

      <p className="text-xs text-mute">
        Figures follow the leads received in the chosen period and show how many of them have converted so far. Reasons for
        lost leads and follow-up activity are not part of this version.
      </p>
    </div>
  );
}
