/**
 * Sales Hub rules: which leads are sales leads, which applicants count as a
 * sale, and the report figures. No browser or Zoho access in this file, so it
 * can be tested on its own.
 */
import type { HubConfig } from "../config/hub";
import type { ZohoField, ZohoRecord } from "./types";

export type LeadResult = "converted" | "duplicate" | "open";
export type LayoutKind = "sales" | "admissions" | "other" | "unknown";

export interface Lead {
  id: string;
  name: string;
  email: string;
  source: string;
  owner: string;
  course: string;
  created: Date | null;
  layoutName: string;
  result: LeadResult;
  /** The matching applicant, when this person has converted. */
  applicant: { id: string; state: string } | null;
  raw: ZohoRecord;
}

export interface Diagnostics {
  stateField: ZohoField | null;
  sourceField: ZohoField | null;
  sourceApi: string;
  courseField: ZohoField | null;
  courseCandidates: ZohoField[];
  /** True when no record came back with a layout name. */
  layoutInfoMissing: boolean;
  layouts: { name: string; kind: LayoutKind; records: number }[];
  states: { name: string; applicants: number; counted: boolean }[];
  /** Converted states from the settings that the state picklist does not contain. */
  statesNotInPicklist: string[];
  totals: {
    records: number;
    salesLeads: number;
    applicants: number;
    convertedApplicants: number;
    conversions: number;
    unmatchedApplicants: number;
    salesLeadsWithoutEmail: number;
  };
}

export interface HubModel {
  leads: Lead[];
  diagnostics: Diagnostics;
}

/** from is inclusive, to is exclusive; null means no limit. */
export interface DateRange {
  from: Date | null;
  to: Date | null;
}

export interface GroupStat {
  key: string;
  leads: number;
  conversions: number;
  rate: number;
}

export interface Summary {
  leads: Lead[];
  total: number;
  conversions: number;
  duplicates: number;
  open: number;
  rate: number;
  bySource: GroupStat[];
  byOwner: GroupStat[];
  byCourse: { key: string; conversions: number }[];
}

/** Lowercase with spacing and punctuation removed, for comparing names. */
export function norm(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

export function normEmail(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

export function toDate(value: unknown): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Zoho values can be text, lookups ({name, id}) or lists. Returns plain text. */
export function plainValue(value: unknown): string {
  if (value == null || value === "") return "";
  if (Array.isArray(value)) return value.map(plainValue).filter(Boolean).join(", ");
  if (typeof value === "object") {
    const object = value as Record<string, unknown>;
    if (object.name != null) return String(object.name);
    if (object.display_value != null) return String(object.display_value);
    return "";
  }
  return String(value);
}

export function fieldLabel(field: ZohoField | null | undefined): string {
  return field ? field.field_label || field.display_label || field.api_name || "" : "";
}

export function findField(fields: ZohoField[], apiName: string): ZohoField | null {
  return fields.find((field) => field.api_name === apiName) ?? null;
}

export function pickValues(field: ZohoField | null | undefined): string[] {
  return (field?.pick_list_values ?? [])
    .map((option) => option.actual_value ?? option.display_value)
    .filter((value): value is string => value != null && value !== "" && value !== "-None-");
}

/** The Blueprint state field is the picklist holding the most converted states. */
export function detectStateField(fields: ZohoField[], convertedStates: string[]): ZohoField | null {
  const wanted = convertedStates.map(norm);
  let best: ZohoField | null = null;
  let bestHits = 0;
  for (const field of fields) {
    const values = pickValues(field).map(norm);
    const hits = wanted.filter((state) => values.includes(state)).length;
    if (hits > bestHits) {
      best = field;
      bestHits = hits;
    }
  }
  return best;
}

/** Best guess at the course field, plus every field that was considered. */
export function detectCourseField(fields: ZohoField[]): { field: ZohoField | null; candidates: ZohoField[] } {
  const skipTypes = ["textarea", "boolean", "date", "datetime", "currency", "integer", "double", "fileupload"];
  const scored: { field: ZohoField; score: number }[] = [];
  for (const field of fields) {
    const label = fieldLabel(field).toLowerCase();
    if (!label.includes("course")) continue;
    if (field.data_type && skipTypes.includes(field.data_type)) continue;
    let score = 1;
    if (norm(label) === "course") score += 100;
    if (field.data_type === "picklist" || field.data_type === "lookup") score += 20;
    if (label.startsWith("course")) score += 10;
    if (/motivation|change|fee|start|date|reason|level|length|duration/.test(label)) score -= 50;
    scored.push({ field, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return {
    field: scored.length > 0 && scored[0].score > 0 ? scored[0].field : null,
    candidates: scored.map((entry) => entry.field),
  };
}

export function layoutOf(record: ZohoRecord): { id?: string; name?: string } | null {
  const layout = record.Layout ?? record.$layout_id;
  return layout && typeof layout === "object" ? (layout as { id?: string; name?: string }) : null;
}

export function layoutNameOf(record: ZohoRecord): string {
  const layout = layoutOf(record);
  return layout?.name ? String(layout.name) : "";
}

function matchesAny(name: string, patterns: string[]): boolean {
  const lower = name.toLowerCase();
  return patterns.some((pattern) => lower.includes(pattern.toLowerCase()));
}

export function classifyLayout(name: string, config: HubConfig): LayoutKind {
  if (!name) return "other";
  if (matchesAny(name, config.admissionsLayoutPatterns)) return "admissions";
  if (matchesAny(name, config.salesLayoutPatterns)) return "sales";
  return "other";
}

function recordName(record: ZohoRecord): string {
  const full = record.Full_Name || [record.First_Name, record.Last_Name].filter(Boolean).join(" ");
  return String(full || "").trim() || "(no name)";
}

function byCreated(a: { id: string; created: Date | null }, b: { id: string; created: Date | null }): number {
  if (a.created && b.created && a.created.getTime() !== b.created.getTime()) {
    return a.created.getTime() - b.created.getTime();
  }
  if (a.created && !b.created) return -1;
  if (!a.created && b.created) return 1;
  return a.id.localeCompare(b.id);
}

interface Applicant {
  id: string;
  email: string;
  state: string;
  converted: boolean;
  course: string;
  modified: Date | null;
}

/**
 * Sorts every record into sales leads and applicants, then applies the
 * conversion rule:
 *   an applicant on the admissions layout, at a converted Blueprint state,
 *   with the same email as a sales lead = one conversion.
 * One person is one conversion. The earliest sales lead gets the credit and
 * any later ones for the same email are marked as duplicates.
 */
export function buildModel(input: { config: HubConfig; fields: ZohoField[]; records: ZohoRecord[] }): HubModel {
  const { config, fields, records } = input;
  const names = config.fields;

  const stateField = names.state
    ? (findField(fields, names.state) ?? { api_name: names.state })
    : detectStateField(fields, config.convertedStates);
  const stateApi = stateField?.api_name ?? null;
  const convertedSet = new Set(config.convertedStates.map(norm));

  const courseDetection = names.course
    ? { field: findField(fields, names.course) ?? { api_name: names.course }, candidates: [] }
    : detectCourseField(fields);
  const courseApi = courseDetection.field?.api_name ?? null;

  const stateOf = (record: ZohoRecord) => (stateApi ? plainValue(record[stateApi]) : "");
  const isConvertedState = (state: string) => state !== "" && convertedSet.has(norm(state));

  const layoutInfoMissing = records.length > 0 && !records.some((record) => layoutNameOf(record));

  const layoutCounts = new Map<string, { name: string; kind: LayoutKind; records: number }>();
  const stateCounts = new Map<string, number>();
  const salesLeads: Lead[] = [];
  const applicants: Applicant[] = [];

  for (const record of records) {
    const layoutName = layoutNameOf(record);
    const state = stateOf(record);
    const kind: LayoutKind = layoutInfoMissing
      ? isConvertedState(state)
        ? "admissions"
        : "sales"
      : classifyLayout(layoutName, config);

    const layoutKey = layoutName || "(no layout name)";
    const entry = layoutCounts.get(layoutKey) ?? { name: layoutKey, kind: layoutInfoMissing ? "unknown" : kind, records: 0 };
    entry.records++;
    layoutCounts.set(layoutKey, entry);

    const email = normEmail(record[names.email]);
    const course = courseApi ? plainValue(record[courseApi]) : "";

    if (kind === "sales") {
      salesLeads.push({
        id: String(record.id),
        name: recordName(record),
        email,
        source: plainValue(record[names.source]),
        owner: plainValue(record.Owner),
        course,
        created: toDate(record.Created_Time),
        layoutName,
        result: "open",
        applicant: null,
        raw: record,
      });
    } else if (kind === "admissions") {
      if (state) stateCounts.set(state, (stateCounts.get(state) ?? 0) + 1);
      applicants.push({
        id: String(record.id),
        email,
        state,
        converted: isConvertedState(state),
        course,
        modified: toDate(record.Modified_Time),
      });
    }
  }

  const convertedByEmail = new Map<string, Applicant>();
  for (const applicant of applicants) {
    if (!applicant.converted || !applicant.email) continue;
    const current = convertedByEmail.get(applicant.email);
    if (!current || (applicant.modified && (!current.modified || applicant.modified > current.modified))) {
      convertedByEmail.set(applicant.email, applicant);
    }
  }

  const leadsByEmail = new Map<string, Lead[]>();
  for (const lead of salesLeads) {
    if (!lead.email) continue;
    const group = leadsByEmail.get(lead.email) ?? [];
    group.push(lead);
    leadsByEmail.set(lead.email, group);
  }

  let conversions = 0;
  for (const [email, group] of leadsByEmail) {
    const applicant = convertedByEmail.get(email);
    if (!applicant) continue;
    group.sort(byCreated);
    group.forEach((lead, index) => {
      lead.result = index === 0 ? "converted" : "duplicate";
      lead.applicant = { id: applicant.id, state: applicant.state };
      if (index === 0 && applicant.course) lead.course = applicant.course;
    });
    conversions++;
  }

  let unmatchedApplicants = 0;
  for (const email of convertedByEmail.keys()) {
    if (!leadsByEmail.has(email)) unmatchedApplicants++;
  }

  const picklistStates = pickValues(stateField);
  const picklistNorm = picklistStates.map(norm);
  const stateNames = [...picklistStates];
  for (const state of stateCounts.keys()) {
    if (!stateNames.includes(state)) stateNames.push(state);
  }

  salesLeads.sort((a, b) => byCreated(b, a));

  return {
    leads: salesLeads,
    diagnostics: {
      stateField,
      sourceField: findField(fields, names.source),
      sourceApi: names.source,
      courseField: courseDetection.field,
      courseCandidates: courseDetection.candidates,
      layoutInfoMissing,
      layouts: [...layoutCounts.values()].sort((a, b) => b.records - a.records),
      states: stateNames.map((name) => ({
        name,
        applicants: stateCounts.get(name) ?? 0,
        counted: isConvertedState(name),
      })),
      statesNotInPicklist:
        picklistStates.length > 0 ? config.convertedStates.filter((state) => !picklistNorm.includes(norm(state))) : [],
      totals: {
        records: records.length,
        salesLeads: salesLeads.length,
        applicants: applicants.length,
        convertedApplicants: convertedByEmail.size,
        conversions,
        unmatchedApplicants,
        salesLeadsWithoutEmail: salesLeads.filter((lead) => !lead.email).length,
      },
    },
  };
}

export function inRange(date: Date | null, range: DateRange): boolean {
  if (!range.from && !range.to) return true;
  if (!date) return false;
  if (range.from && date < range.from) return false;
  if (range.to && date >= range.to) return false;
  return true;
}

function groupStats(leads: Lead[], keyOf: (lead: Lead) => string): GroupStat[] {
  const groups = new Map<string, GroupStat>();
  for (const lead of leads) {
    const key = keyOf(lead) || "Not set";
    const group = groups.get(key) ?? { key, leads: 0, conversions: 0, rate: 0 };
    group.leads++;
    if (lead.result === "converted") group.conversions++;
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, rate: group.leads ? group.conversions / group.leads : 0 }))
    .sort((a, b) => b.rate - a.rate || b.leads - a.leads || a.key.localeCompare(b.key));
}

/** Report figures for the sales leads received in the date range. */
export function summarise(model: HubModel, range: DateRange): Summary {
  const leads = model.leads.filter((lead) => inRange(lead.created, range));
  const converted = leads.filter((lead) => lead.result === "converted");

  const courses = new Map<string, number>();
  for (const lead of converted) {
    const key = lead.course || "Not set";
    courses.set(key, (courses.get(key) ?? 0) + 1);
  }

  return {
    leads,
    total: leads.length,
    conversions: converted.length,
    duplicates: leads.filter((lead) => lead.result === "duplicate").length,
    open: leads.filter((lead) => lead.result === "open").length,
    rate: leads.length ? converted.length / leads.length : 0,
    bySource: groupStats(leads, (lead) => lead.source),
    byOwner: groupStats(leads, (lead) => lead.owner),
    byCourse: [...courses.entries()]
      .map(([key, count]) => ({ key, conversions: count }))
      .sort((a, b) => b.conversions - a.conversions || a.key.localeCompare(b.key)),
  };
}
