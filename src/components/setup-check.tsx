import type { Check, CheckLevel } from "@/lib/checks";
import { num } from "@/lib/format";
import type { Diagnostics, LayoutKind } from "@/lib/logic";
import { EmptyNote, Panel } from "./ui";

const LEVEL: Record<CheckLevel, { label: string; className: string }> = {
  ok: { label: "OK", className: "bg-good-soft text-good-strong" },
  info: { label: "Note", className: "bg-panel text-body" },
  warn: { label: "Check", className: "bg-warn-soft text-warn" },
  problem: { label: "Problem", className: "bg-bad-soft text-bad" },
};

const KIND_LABEL: Record<LayoutKind, string> = {
  sales: "Sales leads",
  admissions: "Applicants",
  other: "Left out",
  unknown: "Unknown",
};

export function SetupCheck({ checks, diagnostics }: { checks: Check[]; diagnostics: Diagnostics }) {
  return (
    <div className="space-y-5">
      <Panel title="How the hub read your CRM" hint="Anything marked Problem affects the figures">
        <ul className="divide-y divide-line">
          {checks.map((check) => (
            <li key={check.title} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-4 px-5 py-3.5">
              <span
                className={`h-fit w-fit rounded-full px-2.5 py-0.5 text-xs font-semibold ${LEVEL[check.level].className}`}
              >
                {LEVEL[check.level].label}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-navy">{check.title}</p>
                <p className="mt-0.5 text-sm break-words">{check.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Layouts and lead sources" hint="How each combination is treated">
          {diagnostics.groups.length === 0 ? (
            <EmptyNote>No leads loaded.</EmptyNote>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-mute">
                  <th className="py-2.5 pl-5 font-medium">Layout</th>
                  <th className="py-2.5 pr-3 font-medium">Lead source</th>
                  <th className="py-2.5 pr-4 text-right font-medium">Leads</th>
                  <th className="py-2.5 pr-5 font-medium">Treated as</th>
                </tr>
              </thead>
              <tbody>
                {diagnostics.groups.map((group) => (
                  <tr key={`${group.layout}|${group.source}|${group.kind}`} className="border-b border-line last:border-0">
                    <td className="py-2.5 pr-3 pl-5 font-medium text-navy">{group.layout}</td>
                    <td className="py-2.5 pr-3">{group.source}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{num(group.records)}</td>
                    <td className="py-2.5 pr-5">{KIND_LABEL[group.kind]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel title="Blueprint states" hint="Every state is an application; these also count as a sale">
          {diagnostics.states.length === 0 ? (
            <EmptyNote>The Blueprint state field was not found.</EmptyNote>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-mute">
                  <th className="py-2.5 pl-5 font-medium">State</th>
                  <th className="py-2.5 pr-4 text-right font-medium">Applicants now</th>
                  <th className="py-2.5 pr-5 font-medium">Counts as sale</th>
                </tr>
              </thead>
              <tbody>
                {diagnostics.states.map((state) => (
                  <tr key={state.name} className="border-b border-line last:border-0">
                    <td className="py-2.5 pl-5 font-medium text-navy">{state.name}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{num(state.applicants)}</td>
                    <td className="py-2.5 pr-5">
                      {state.counted ? <span className="font-semibold text-good-strong">Yes</span> : <span className="text-mute">No</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </div>
  );
}
