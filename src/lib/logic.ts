/**
 * Sales Hub rules: which leads are sales leads, which applicants count as a
 * sale, and the report figures. No browser or Zoho access in this file, so it
 * can be tested on its own.
 */
import type { HubConfig } from "../config/hub";
import { hashEmail, hashName, hashPhone, type HistoricStudent } from "./historic";
import { sha256 } from "./sha256";
import type { Viewer, ZohoCustomView, ZohoField, ZohoRecord } from "./types";
import { resolveSourceViews, sourceViewOf, type SourceViewStatus } from "./views";

/**
 * How far a lead has got.
 *   "converted" a sale: the person is at one of the sale states on the
 *               Admissions Blueprint, or on the historic student list. A sale
 *               is still an application, and is counted as one.
 *   "applied"   an application that is not a sale yet: the person is at any
 *               other state on the Admissions Blueprint.
 *   "duplicate" a repeat enquiry from someone whose first enquiry has the credit.
 *   "open"      no application.
 */
export type LeadResult = "converted" | "applied" | "duplicate" | "open";

/** True for a lead that became an application, whether or not it has gone on to be a sale. */
export function hasApplied(lead: { result: LeadResult }): boolean {
  return lead.result === "converted" || lead.result === "applied";
}
export type LayoutKind = "sales" | "admissions" | "other" | "unknown";

export interface Lead {
  id: string;
  name: string;
  email: string;
  source: string;
  /**
   * The row of the Lead sources table this lead counts in: one of the sources
   * listed in the settings, or the "Other" row for every other source and for
   * no source. With none listed it is the lead's own source, or "" for none.
   */
  sourceGroup: string;
  /**
   * The same, for a period shown as leads, applications and sales. There the
   * application form has a row of its own rather than counting under "Other".
   */
  funnelSourceGroup: string;
  owner: string;
  /** Zoho user id of the lead owner, or "" when Zoho did not give one. */
  ownerId: string;
  /** The person selected to take the call, or "" when nobody is. */
  callTaker: string;
  /**
   * Everyone this lead counts for: its owner and the person selected to take
   * the call. Zoho user ids, or "name:…" for a name with no matching user.
   */
  creditIds: string[];
  course: string;
  /**
   * A course taken as well as the main one: the Bridging Maths row's name
   * when the Bridging Maths box is ticked on the application, otherwise "".
   * Counted in its own row of Sales by course.
   */
  extraCourse: string;
  created: Date | null;
  /** Course start date, for a lead matched to a student on the historic list. Otherwise null. */
  courseStart: Date | null;
  layoutName: string;
  result: LeadResult;
  /**
   * The matching application, when this person has applied. "blueprint" is an
   * Admissions applicant, at the state given; "historic" is a student from
   * the historic list.
   */
  applicant: { id: string; state: string; via: "blueprint" | "historic" } | null;
  raw: ZohoRecord;
}

export interface Diagnostics {
  stateField: ZohoField | null;
  sourceField: ZohoField | null;
  sourceApi: string;
  courseField: ZohoField | null;
  courseCandidates: ZohoField[];
  /**
   * How the Course Select field and the Bridging Maths box on the application
   * record were used, for leads received from `from` (null = every lead).
   */
  courseSelect: {
    from: Date | null;
    /** API names from the settings, "" when not used. */
    courseApi: string;
    bridgingApi: string;
    /** Whether Zoho's field list has each one. */
    courseField: ZohoField | null;
    bridgingField: ZohoField | null;
    /** Sales whose course came from Course Select. */
    sales: number;
    /** Sales from an application record whose Course Select is empty. */
    salesWithoutCourse: number;
    /** Sales counted in the Bridging Maths row. */
    bridgingSales: number;
  };
  /** The field saying who was selected to take the call, when one was found. */
  callTakerField: ZohoField | null;
  /** Call-taker names that match no Zoho user, so can't be tied to a sign-in. */
  callTakersUnmatched: string[];
  /** True when no record came back with a layout name. */
  layoutInfoMissing: boolean;
  layouts: { name: string; kind: LayoutKind; records: number }[];
  /** Every layout and lead source combination found, and how its leads are treated. */
  groups: { layout: string; source: string; kind: LayoutKind; records: number }[];
  states: { name: string; applicants: number; counted: boolean }[];
  /** Converted states from the settings that the state picklist does not contain. */
  statesNotInPicklist: string[];
  /**
   * The saved Zoho filters listed as lead sources in the settings: whether
   * each was found and applied, and how many sales leads it picked out.
   */
  sourceViews: (SourceViewStatus & { leads: number })[];
  /** The sources counted together in the "Other" row of the Lead sources table, biggest first. */
  otherSources: { name: string; leads: number }[];
  totals: {
    records: number;
    salesLeads: number;
    applicants: number;
    /** Records on the admissions layout with no Blueprint state, so not counted as an application. */
    applicantsWithoutState: number;
    /** Applicants not at a sale state whose lead was received before the application step is counted from. */
    applicationsBeforeFunnel: number;
    convertedApplicants: number;
    /** Sales: each person once. */
    conversions: number;
    /** Applications, sales included: each person once. */
    applications: number;
    /** Applicants at a sale state with no matching sales enquiry. */
    unmatchedApplicants: number;
    /** Applicants not yet at a sale state with no matching sales enquiry. */
    unmatchedApplications: number;
    salesLeadsWithoutEmail: number;
    salesLeadsWithCallTaker: number;
    /** Leads sorted by lead source because their layout name was not recognised. */
    sortedBySource: number;
    /** Leads with no layout name and no recognised source, sorted by Blueprint state alone. */
    sortedByGuess: number;
    /** Students in the historic list. */
    historicStudents: number;
    /** Conversions that came from the historic list rather than the Blueprint. */
    historicConversions: number;
    /** Historic students that matched no open sales lead. */
    historicUnmatched: number;
  };
}

export interface HubModel {
  leads: Lead[];
  /** Everyone who owns a sales lead or was selected to take a call. */
  people: Person[];
  diagnostics: Diagnostics;
}

/** from is inclusive, to is exclusive; null means no limit. */
export interface DateRange {
  from: Date | null;
  to: Date | null;
}

/** The funnel for a set of leads: leads, then applications, then sales. */
export interface Funnel {
  leads: number;
  /** Leads that became an application. Sales are included: a sale is still an application. */
  applications: number;
  /** Leads that became a sale. */
  conversions: number;
  /** Lead to application: applications ÷ leads. */
  applicationRate: number;
  /** Application to sale: sales ÷ applications. */
  saleRate: number;
  /** Lead to sale, the whole way: sales ÷ leads. */
  rate: number;
}

export interface GroupStat extends Funnel {
  key: string;
}

/** A funnel with nothing in it. */
export function emptyFunnel(): Funnel {
  return { leads: 0, applications: 0, conversions: 0, applicationRate: 0, saleRate: 0, rate: 0 };
}

/** Adds one lead to a funnel's counts. The rates are worked out afterwards by withRates. */
function countLead(funnel: Funnel, lead: Lead): void {
  funnel.leads++;
  if (hasApplied(lead)) funnel.applications++;
  if (lead.result === "converted") funnel.conversions++;
}

function withRates<T extends Funnel>(funnel: T): T {
  return {
    ...funnel,
    applicationRate: funnel.leads ? funnel.applications / funnel.leads : 0,
    saleRate: funnel.applications ? funnel.conversions / funnel.applications : 0,
    rate: funnel.leads ? funnel.conversions / funnel.leads : 0,
  };
}

export interface Summary {
  leads: Lead[];
  total: number;
  /** Leads that became an application, sales included. */
  applications: number;
  /** Leads that became a sale. */
  conversions: number;
  duplicates: number;
  /** Leads with no application that are not a repeat enquiry. */
  open: number;
  /** Lead to application: applications ÷ leads. */
  applicationRate: number;
  /** Application to sale: sales ÷ applications. */
  saleRate: number;
  /** Lead to sale, the whole way: sales ÷ leads. */
  rate: number;
  bySource: GroupStat[];
  byOwner: OwnerStat[];
  byCourse: { key: string; conversions: number }[];
  /**
   * Sales counted in two rows of byCourse: their main course and Bridging
   * Maths. The rows add up to the sales with a course plus this.
   */
  twoCourseSales: number;
}

/** A team member's figures. id is their Zoho user id, or "" when unknown. */
export interface OwnerStat extends GroupStat {
  id: string;
}

/** "company" sees everyone's leads and tasks; "own" sees only what they own. */
export type AccessLevel = "company" | "own";

export interface Access {
  level: AccessLevel;
  /** Plain sentence saying why this view was chosen. */
  reason: string;
}

export interface Person {
  id: string;
  name: string;
}

export type TaskState = "overdue" | "today" | "upcoming" | "undated" | "done";

export interface Task {
  id: string;
  subject: string;
  owner: string;
  ownerId: string;
  /** Due date at local midnight. */
  due: Date | null;
  status: string;
  priority: string;
  /** Name of the lead or other record the task is about. */
  relatedTo: string;
  closed: Date | null;
  state: TaskState;
}

export interface TaskCounts {
  open: number;
  overdue: number;
  today: number;
  /** Tasks finished inside the chosen period. */
  completed: number;
}

export interface OwnerTaskStat extends TaskCounts {
  id: string;
  key: string;
}

export interface TaskSummary extends TaskCounts {
  openTasks: Task[];
  completedTasks: Task[];
  byOwner: OwnerTaskStat[];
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

/**
 * True when a tick box has been ticked. Zoho holds one as true/false, or, for
 * a list of boxes, as the list of the options that are ticked.
 */
export function isTicked(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(isTicked);
  if (typeof value === "boolean") return value;
  const text = plainValue(value).trim().toLowerCase();
  return text !== "" && !["false", "no", "0", "none", "-none-"].includes(text);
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

/**
 * The field saying who was selected to take the call: a field with "call" in
 * its label that holds a person. A Zoho user field is preferred; a picklist or
 * text field is only accepted when its label clearly names a person.
 */
export function detectCallTakerField(fields: ZohoField[]): ZohoField | null {
  const namesAPerson = /taken by|taker|taking|assigned|allocated|handler|handled|adviser|advisor|agent|staff|owner|\bwho\b|\bwith\b|\bby\b/;
  let best: ZohoField | null = null;
  let bestScore = 0;
  for (const field of fields) {
    const label = fieldLabel(field).toLowerCase();
    if (!/\bcall/.test(label)) continue;
    const person = namesAPerson.test(label);
    let score = 0;
    if (field.data_type === "userlookup") score = person ? 30 : 20;
    else if ((field.data_type === "picklist" || field.data_type === "text") && person) score = 10;
    if (score > bestScore) {
      best = field;
      bestScore = score;
    }
  }
  return best;
}

/**
 * The Information Request preferred call datetime. Matches the CRM label
 * "Preferred Contact Date & Time" (spacing/punctuation ignored).
 */
export function detectPreferredContactField(fields: ZohoField[]): ZohoField | null {
  let best: ZohoField | null = null;
  let bestScore = 0;
  for (const field of fields) {
    const label = fieldLabel(field).toLowerCase();
    const api = field.api_name.toLowerCase();
    let score = 0;
    if (norm(label).includes("preferredcontactdate")) score += 100;
    else if (label.includes("preferred contact") && (label.includes("date") || label.includes("time"))) score += 80;
    else if (label.includes("preferred") && (label.includes("date") || label.includes("time"))) score += 40;
    else if (api.includes("preferred_contact")) score += 60;
    if (field.data_type === "datetime") score += 20;
    else if (field.data_type === "date") score += 5;
    if (score > bestScore) {
      best = field;
      bestScore = score;
    }
  }
  return bestScore > 0 ? best : null;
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

/**
 * The name a lead source is reported under. Sources listed together in the
 * settings are the same thing under different names, and are counted as one.
 * Capitals, spacing and punctuation are ignored when matching.
 */
export function sourceName(source: string, config: HubConfig): string {
  const wanted = norm(source);
  if (!wanted) return source;
  const group = config.sourceGroups.find(
    (entry) => norm(entry.name) === wanted || entry.sources.some((other) => norm(other) === wanted),
  );
  return group ? group.name : source;
}

/** True when a lead source is empty or one of Zoho's ways of saying none is set. */
function isBlankSource(source: string): boolean {
  const plain = norm(source);
  return plain === "" || plain === "notset" || plain === "none";
}

/**
 * The row of the Lead sources table a source counts in. With sources listed
 * in the settings, that is the listed source or the "Other" row, which also
 * takes leads with no source set. With none listed it is the source itself,
 * or "" when none is set.
 */
export function sourceRow(source: string, config: HubConfig, shown: string[] = config.shownSources): string {
  const plain = norm(source);
  if (shown.length > 0) {
    return shown.find((name) => norm(name) === plain) ?? config.otherSourcesName;
  }
  return isBlankSource(source) ? "" : source.trim();
}

/**
 * The sources listed by name when a period is shown as leads, applications
 * and sales: the application form first, then the sources listed in the
 * settings. Empty when every source is listed separately.
 */
export function funnelShownSources(config: HubConfig): string[] {
  if (config.shownSources.length === 0 || !config.applicationSourceName) return config.shownSources;
  const name = norm(config.applicationSourceName);
  return [config.applicationSourceName, ...config.shownSources.filter((source) => norm(source) !== name)];
}

/** The row of the Lead sources table a lead counts in, for the funnel or for leads and conversions only. */
export function sourceGroupOf(lead: Lead, funnel: boolean): string {
  return funnel ? lead.funnelSourceGroup : lead.sourceGroup;
}

/** Sorts a lead by its lead source, for leads whose layout name is not recognised. */
export function classifySource(source: string, config: HubConfig): LayoutKind {
  if (!source) return "other";
  if (matchesAny(source, config.admissionsSourcePatterns)) return "admissions";
  if (matchesAny(source, config.salesSourcePatterns)) return "sales";
  return "other";
}

/** Reads a Zoho lookup value such as Owner: {name, id}. */
function lookupOf(value: unknown): Person {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const object = value as Record<string, unknown>;
    return { id: object.id != null ? String(object.id) : "", name: object.name != null ? String(object.name) : "" };
  }
  return { id: "", name: plainValue(value) };
}

function includesAny(value: string, patterns: string[]): string | null {
  const lower = value.toLowerCase();
  return patterns.find((pattern) => pattern.trim() !== "" && lower.includes(pattern.trim().toLowerCase())) ?? null;
}

/**
 * Decides which view the signed-in person gets. Anyone not matched by the
 * company-view settings sees only their own leads and tasks, and so does
 * anyone Zoho could not identify.
 */
export function resolveAccess(viewer: Viewer | null, config: HubConfig): Access {
  if (!viewer || !viewer.id) return { level: "own", reason: "Zoho did not say who is signed in." };
  const rules = config.access;

  const email = normEmail(viewer.email);
  if (email && rules.companyViewEmails.some((entry) => normEmail(entry) === email)) {
    return { level: "company", reason: "Company view: this email is listed for it in the hub settings." };
  }
  if (email && rules.companyViewEmailHashes.length > 0) {
    const fingerprint = sha256(email);
    if (rules.companyViewEmailHashes.some((entry) => entry.trim().toLowerCase() === fingerprint)) {
      return { level: "company", reason: "Company view: this sign-in is listed for it in the hub settings." };
    }
  }
  const role = includesAny(viewer.roleName, rules.companyViewRoles);
  if (role) {
    return { level: "company", reason: `Company view: the Zoho role "${viewer.roleName}" contains "${role}".` };
  }
  const profile = includesAny(viewer.profileName, rules.companyViewProfiles);
  if (profile) {
    return { level: "company", reason: `Company view: the Zoho profile "${viewer.profileName}" contains "${profile}".` };
  }
  return {
    level: "own",
    reason: `Own view: the Zoho role "${viewer.roleName || "not set"}" and profile "${
      viewer.profileName || "not set"
    }" are not set up for the company view.`,
  };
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
  name: string;
  email: string;
  source: string;
  owner: string;
  ownerId: string;
  state: string;
  converted: boolean;
  course: string;
  /** The Course Select field on the application record. */
  courseSelect: string;
  /** Whether the Bridging Maths box on the application record is ticked. */
  bridgingMaths: boolean;
  created: Date | null;
  modified: Date | null;
  layoutName: string;
  raw: ZohoRecord;
}

/**
 * Sorts every record into sales leads and applicants, then works out how far
 * each lead has got:
 *   an applicant on the admissions layout, at any Blueprint state, with the
 *   same email as a sales lead = one application;
 *   at one of the sale states = one sale as well. A sale stays an application.
 * One person is one application and at most one sale. The earliest sales lead
 * gets the credit and any later ones for the same email are marked as
 * duplicates.
 *
 * An applicant with no matching sales lead at all (a direct application)
 * still counts as one lead and one application, and as one sale once at a
 * sale state.
 *
 * Each sales lead counts for its owner and for the person selected to take
 * the call. The viewer, when given, is who is signed in, so that a call taker
 * recorded by name can be tied to them.
 */
export function buildModel(input: {
  config: HubConfig;
  fields: ZohoField[];
  records: ZohoRecord[];
  viewer?: Person | null;
  /** Historic students used as a second conversion source. Empty means Blueprint only. */
  historic?: HistoricStudent[];
  /**
   * Saved filters from Zoho, with their rules. A lead that meets one listed
   * in the settings is reported under the filter's name, not its Lead Source.
   */
  views?: ZohoCustomView[];
}): HubModel {
  const { config, fields, records } = input;
  const funnelShown = funnelShownSources(config);
  const historic = input.historic ?? [];
  const names = config.fields;

  const callTakerField = names.callTaker
    ? (findField(fields, names.callTaker) ?? { api_name: names.callTaker })
    : detectCallTakerField(fields);
  const callApi = callTakerField?.api_name ?? null;
  const callTakers = new Map<string, Person>();

  const stateField = names.state
    ? (findField(fields, names.state) ?? { api_name: names.state })
    : detectStateField(fields, config.convertedStates);
  const stateApi = stateField?.api_name ?? null;
  const convertedSet = new Set(config.convertedStates.map(norm));

  const courseDetection = names.course
    ? { field: findField(fields, names.course) ?? { api_name: names.course }, candidates: [] }
    : detectCourseField(fields);
  const courseApi = courseDetection.field?.api_name ?? null;

  // From the day given in the settings, an application's course is its Course
  // Select field, and a ticked Bridging Maths box counts as a course as well.
  const courseSelectFrom = courseSelectStart(config);
  const usesCourseSelect = (created: Date | null) =>
    !courseSelectFrom || (created != null && created >= courseSelectFrom);
  const isBridgingCourse = (course: string) =>
    config.bridgingMathsName !== "" && norm(course).startsWith(norm(config.bridgingMathsName));
  /** Gives the lead credited with an application that application's course. */
  const takeCourse = (lead: Lead, applicant: Applicant) => {
    if (!usesCourseSelect(lead.created)) {
      if (applicant.course) lead.course = applicant.course;
      return;
    }
    const course = applicant.courseSelect || applicant.course;
    if (course) lead.course = course;
    // The bridging course bought on its own counts once, in the same row.
    lead.extraCourse =
      config.bridgingMathsName !== "" && (applicant.bridgingMaths || isBridgingCourse(applicant.courseSelect))
        ? config.bridgingMathsName
        : "";
  };

  const stateOf = (record: ZohoRecord) => (stateApi ? plainValue(record[stateApi]) : "");
  const isConvertedState = (state: string) => state !== "" && convertedSet.has(norm(state));

  const layoutInfoMissing = records.length > 0 && !records.some((record) => layoutNameOf(record));

  // Saved Zoho filters that mark a lead source, such as "ELCAS".
  const sourceViews = resolveSourceViews(input.views ?? [], config.sourceViews);
  const viewLeads = new Map<string, number>();
  const reportedSource = (record: ZohoRecord, source: string): string =>
    sourceViewOf(record, sourceViews.views) ?? sourceName(source, config);

  const layoutCounts = new Map<string, { name: string; kind: LayoutKind; records: number }>();
  const groupCounts = new Map<string, { layout: string; source: string; kind: LayoutKind; records: number }>();
  const stateCounts = new Map<string, number>();
  const salesLeads: Lead[] = [];
  const applicants: Applicant[] = [];

  let sortedBySource = 0;
  let sortedByGuess = 0;

  for (const record of records) {
    const layoutName = layoutNameOf(record);
    const state = stateOf(record);

    // The layout decides. If its name isn't recognised, the lead source does.
    const source = plainValue(record[names.source]);
    let kind = classifyLayout(layoutName, config);
    let shownKind = kind;
    if (kind === "other") {
      const bySource = classifySource(source, config);
      if (bySource !== "other") {
        kind = shownKind = bySource;
        sortedBySource++;
      } else if (layoutInfoMissing) {
        kind = isConvertedState(state) ? "admissions" : "sales";
        shownKind = "unknown";
        sortedByGuess++;
      }
    }

    const layoutKey = layoutName || "(no layout name)";
    const countKey = `${layoutKey}|${shownKind}`;
    const entry = layoutCounts.get(countKey) ?? { name: layoutKey, kind: shownKind, records: 0 };
    entry.records++;
    layoutCounts.set(countKey, entry);

    const groupKey = `${countKey}|${source}`;
    const group = groupCounts.get(groupKey) ?? { layout: layoutKey, source: source || "(none)", kind: shownKind, records: 0 };
    group.records++;
    groupCounts.set(groupKey, group);

    const email = normEmail(record[names.email]);
    const course = courseApi ? plainValue(record[courseApi]) : "";

    if (kind === "sales") {
      const owner = lookupOf(record.Owner);
      const taker = callApi ? lookupOf(record[callApi]) : { id: "", name: "" };
      if (taker.name === "-None-") taker.name = "";
      if (taker.id || taker.name) callTakers.set(String(record.id), taker);
      const view = sourceViewOf(record, sourceViews.views);
      if (view) viewLeads.set(view, (viewLeads.get(view) ?? 0) + 1);
      salesLeads.push({
        id: String(record.id),
        name: recordName(record),
        email,
        source: view ?? sourceName(source, config),
        sourceGroup: sourceRow(view ?? sourceName(source, config), config),
        funnelSourceGroup: sourceRow(view ?? sourceName(source, config), config, funnelShown),
        owner: owner.name,
        ownerId: owner.id,
        callTaker: taker.name,
        creditIds: [],
        course,
        extraCourse: "",
        created: toDate(record.Created_Time),
        courseStart: null,
        layoutName,
        result: "open",
        applicant: null,
        raw: record,
      });
    } else if (kind === "admissions") {
      if (state) stateCounts.set(state, (stateCounts.get(state) ?? 0) + 1);
      const owner = lookupOf(record.Owner);
      // An applicant with no Lead Source of its own came in through the application form.
      const reported = reportedSource(record, source);
      applicants.push({
        id: String(record.id),
        name: recordName(record),
        email,
        source: isBlankSource(reported) ? config.applicationSourceName : reported,
        owner: owner.name,
        ownerId: owner.id,
        state,
        converted: isConvertedState(state),
        course,
        courseSelect: names.courseSelect ? plainValue(record[names.courseSelect]).trim() : "",
        bridgingMaths: names.bridgingMaths ? isTicked(record[names.bridgingMaths]) : false,
        created: toDate(record.Created_Time),
        modified: toDate(record.Modified_Time),
        layoutName,
        raw: record,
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
      lead.applicant = { id: applicant.id, state: applicant.state, via: "blueprint" };
      if (index === 0) takeCourse(lead, applicant);
    });
    conversions++;
  }

  // Snapshot before direct applications are added, so layout sales figures stay clean.
  const salesLeadCount = salesLeads.length;
  const salesLeadsWithoutEmail = salesLeads.filter((lead) => !lead.email).length;

  // Applicants with no matching sales enquiry (direct applications). Each one
  // counts as one lead and one application, and as one sale at a sale state.
  let unmatchedApplicants = 0;
  let unmatchedApplications = 0;
  const addDirect = (applicant: Applicant) => {
    const lead: Lead = {
      id: applicant.id,
      name: applicant.name,
      email: applicant.email,
      source: applicant.source,
      sourceGroup: sourceRow(applicant.source, config),
      funnelSourceGroup: sourceRow(applicant.source, config, funnelShown),
      owner: applicant.owner,
      ownerId: applicant.ownerId,
      callTaker: "",
      creditIds: [],
      course: applicant.course,
      extraCourse: "",
      created: applicant.created,
      courseStart: null,
      layoutName: applicant.layoutName,
      result: applicant.converted ? "converted" : "applied",
      applicant: { id: applicant.id, state: applicant.state, via: "blueprint" },
      raw: applicant.raw,
    };
    takeCourse(lead, applicant);
    salesLeads.push(lead);
    if (applicant.converted) {
      unmatchedApplicants++;
      conversions++;
    } else {
      unmatchedApplications++;
    }
  };
  for (const applicant of convertedByEmail.values()) {
    if (!leadsByEmail.has(applicant.email)) addDirect(applicant);
  }
  for (const applicant of applicants) {
    if (!applicant.converted || applicant.email) continue;
    addDirect(applicant);
  }

  // Historic students. Only for sales leads still open: if the Blueprint
  // already converted them, that answer wins and the spreadsheet is ignored.
  const uniqueIndex = (keyOf: (student: HistoricStudent) => string) => {
    const counts = new Map<string, number>();
    for (const student of historic) {
      const key = keyOf(student);
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const index = new Map<string, HistoricStudent>();
    for (const student of historic) {
      const key = keyOf(student);
      if (key && counts.get(key) === 1) index.set(key, student);
    }
    return index;
  };
  const byEmail = uniqueIndex((student) => student.emailHash);
  const byPhone = uniqueIndex((student) => student.phoneHash);
  const byName = uniqueIndex((student) => student.nameHash);

  const leadPhone = (lead: Lead) =>
    plainValue(lead.raw.Phone) || plainValue(lead.raw.Mobile) || plainValue(lead.raw.Mobile_Number);

  const studentFor = (lead: Lead): HistoricStudent | null => {
    if (lead.email) {
      const match = byEmail.get(hashEmail(lead.email));
      if (match) return match;
    }
    const phone = leadPhone(lead);
    if (phone) {
      const match = byPhone.get(hashPhone(phone));
      if (match) return match;
    }
    if (lead.name) {
      const match = byName.get(hashName(lead.name));
      if (match) return match;
    }
    return null;
  };

  const historicGroups = new Map<HistoricStudent, Lead[]>();
  for (const lead of salesLeads) {
    if (lead.result !== "open") continue;
    const student = studentFor(lead);
    if (!student) continue;
    const group = historicGroups.get(student) ?? [];
    group.push(lead);
    historicGroups.set(student, group);
  }

  let historicConversions = 0;
  for (const [student, group] of historicGroups) {
    group.sort(byCreated);
    group.forEach((lead, index) => {
      lead.result = index === 0 ? "converted" : "duplicate";
      lead.applicant = {
        id: `historic:${student.emailHash || student.phoneHash || student.nameHash}`,
        state: "Historic student",
        via: "historic",
      };
      if (index === 0 && student.course) lead.course = student.course;
      if (index === 0) lead.courseStart = toDate(student.startDate);
    });
    historicConversions++;
    conversions++;
  }
  const historicUnmatched = historic.length - historicGroups.size;

  // Applications that are not a sale yet: applicants at any other Blueprint
  // state. Worked out last, so the sales above are exactly as they would be
  // without it. Someone already counted as a sale is not counted again. Only
  // for leads received since the application step has been recorded; earlier
  // leads are left as they were.
  const funnelFrom = funnelStart(config);
  const tracked = (created: Date | null) => !funnelFrom || (created != null && created >= funnelFrom);
  const pendingByEmail = new Map<string, Applicant>();
  let applicantsWithoutState = 0;
  let applicationsBeforeFunnel = 0;
  const addPending = (applicant: Applicant) => {
    if (tracked(applicant.created)) addDirect(applicant);
    else applicationsBeforeFunnel++;
  };
  for (const applicant of applicants) {
    if (applicant.converted) continue;
    if (!applicant.state) {
      applicantsWithoutState++;
      continue;
    }
    if (!applicant.email) {
      addPending(applicant);
      continue;
    }
    if (convertedByEmail.has(applicant.email)) continue;
    const current = pendingByEmail.get(applicant.email);
    if (!current || (applicant.modified && (!current.modified || applicant.modified > current.modified))) {
      pendingByEmail.set(applicant.email, applicant);
    }
  }
  for (const [email, applicant] of pendingByEmail) {
    const group = leadsByEmail.get(email);
    if (!group) {
      addPending(applicant);
      continue;
    }
    if (group.some((lead) => lead.result === "converted")) continue;
    const open = group.filter((lead) => lead.result === "open").sort(byCreated);
    if (open.length === 0) continue;
    // The first enquiry gets the credit. When it came before the application
    // step was recorded, nothing changes.
    if (!tracked(open[0].created)) {
      applicationsBeforeFunnel++;
      continue;
    }
    open.forEach((lead, index) => {
      lead.result = index === 0 ? "applied" : "duplicate";
      lead.applicant = { id: applicant.id, state: applicant.state, via: "blueprint" };
      if (index === 0) takeCourse(lead, applicant);
    });
  }

  // How Course Select and the Bridging Maths box were used, for the Setup check.
  const applicantById = new Map(applicants.map((applicant) => [applicant.id, applicant]));
  const courseSelectUse = { sales: 0, salesWithoutCourse: 0, bridgingSales: 0 };
  for (const lead of salesLeads) {
    if (lead.result !== "converted" || lead.applicant?.via !== "blueprint" || !usesCourseSelect(lead.created)) continue;
    if (applicantById.get(lead.applicant.id)?.courseSelect) courseSelectUse.sales++;
    else courseSelectUse.salesWithoutCourse++;
    if (lead.extraCourse) courseSelectUse.bridgingSales++;
  }

  const picklistStates = pickValues(stateField);
  const picklistNorm = picklistStates.map(norm);
  const stateNames = [...picklistStates];
  for (const state of stateCounts.keys()) {
    if (!stateNames.includes(state)) stateNames.push(state);
  }

  salesLeads.sort((a, b) => byCreated(b, a));

  // What the "Other" row of the Lead sources table is made of.
  const otherCounts = new Map<string, number>();
  if (config.shownSources.length > 0) {
    for (const lead of salesLeads) {
      if (lead.sourceGroup !== config.otherSourcesName) continue;
      const name = sourceRow(lead.source, { ...config, shownSources: [] }) || "No source set";
      otherCounts.set(name, (otherCounts.get(name) ?? 0) + 1);
    }
  }
  const otherSources = [...otherCounts.entries()]
    .map(([name, leads]) => ({ name, leads }))
    .sort((a, b) => b.leads - a.leads || a.name.localeCompare(b.name));

  // Who each lead counts for. Known Zoho users first, so a call taker recorded
  // only by name ("Jo" or "Jo Example") can be tied to the right user.
  const users = new Map<string, string>();
  const remember = (id: string, name: string) => {
    if (id && !users.get(id)) users.set(id, name);
  };
  if (input.viewer) remember(input.viewer.id, input.viewer.name);
  for (const lead of salesLeads) {
    remember(lead.ownerId, lead.owner);
    const taker = callTakers.get(lead.id);
    if (taker) remember(taker.id, taker.name);
  }
  const userList = [...users.entries()];
  const named = new Map<string, string>();
  const idForName = (name: string): string => {
    const wanted = norm(name);
    const known = named.get(wanted);
    if (known) return known;
    const full = userList.filter(([, userName]) => norm(userName) === wanted);
    const first = userList.filter(([, userName]) => norm(userName.trim().split(/\s+/)[0]) === wanted);
    const id = full.length === 1 ? full[0][0] : first.length === 1 ? first[0][0] : `name:${wanted}`;
    named.set(wanted, id);
    if (!users.has(id)) users.set(id, name);
    return id;
  };

  const credited = new Set<string>();
  const callTakersUnmatched = new Set<string>();
  for (const lead of salesLeads) {
    const ownerKey = lead.ownerId || (lead.owner ? idForName(lead.owner) : "");
    const taker = callTakers.get(lead.id);
    const takerKey = taker ? taker.id || idForName(taker.name) : "";
    if (taker && takerKey.startsWith("name:")) callTakersUnmatched.add(taker.name);
    lead.creditIds = [...new Set([ownerKey, takerKey].filter(Boolean))];
    for (const id of lead.creditIds) credited.add(id);
  }
  const people = [...credited]
    .map((id) => ({ id, name: users.get(id) || "(no name)" }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    leads: salesLeads,
    people,
    diagnostics: {
      stateField,
      sourceField: findField(fields, names.source),
      sourceApi: names.source,
      courseField: courseDetection.field,
      courseCandidates: courseDetection.candidates,
      courseSelect: {
        from: courseSelectFrom,
        courseApi: names.courseSelect,
        bridgingApi: names.bridgingMaths,
        courseField: names.courseSelect ? findField(fields, names.courseSelect) : null,
        bridgingField: names.bridgingMaths ? findField(fields, names.bridgingMaths) : null,
        ...courseSelectUse,
      },
      callTakerField,
      callTakersUnmatched: [...callTakersUnmatched].sort(),
      layoutInfoMissing,
      layouts: [...layoutCounts.values()].sort((a, b) => b.records - a.records),
      groups: [...groupCounts.values()].sort((a, b) => b.records - a.records),
      states: stateNames.map((name) => ({
        name,
        applicants: stateCounts.get(name) ?? 0,
        counted: isConvertedState(name),
      })),
      statesNotInPicklist:
        picklistStates.length > 0 ? config.convertedStates.filter((state) => !picklistNorm.includes(norm(state))) : [],
      sourceViews: sourceViews.statuses.map((status) => ({ ...status, leads: viewLeads.get(status.name) ?? 0 })),
      otherSources,
      totals: {
        records: records.length,
        salesLeads: salesLeadCount,
        applicants: applicants.length,
        applicantsWithoutState,
        applicationsBeforeFunnel,
        convertedApplicants: convertedByEmail.size,
        conversions,
        applications: salesLeads.filter(hasApplied).length,
        unmatchedApplicants,
        unmatchedApplications,
        salesLeadsWithoutEmail,
        salesLeadsWithCallTaker: callTakers.size,
        sortedBySource,
        sortedByGuess,
        historicStudents: historic.length,
        historicConversions,
        historicUnmatched,
      },
    },
  };
}

/** The first day the application step is counted from, or null when it is counted for every lead. */
export function funnelStart(config: Pick<HubConfig, "funnelFrom">): Date | null {
  return toLocalDay(config.funnelFrom);
}

/** A lead's course as shown in a list: the main course, with "+ Bridging Maths" when that is taken as well. */
export function courseText(lead: Pick<Lead, "course" | "extraCourse">): string {
  const course = lead.course.trim();
  const extra = lead.extraCourse.trim();
  if (!extra) return course;
  if (!course || norm(course).startsWith(norm(extra))) return extra;
  return `${course} + ${extra}`;
}

/** The first day Course Select and the Bridging Maths box are read from, or null for every lead. */
export function courseSelectStart(config: Pick<HubConfig, "courseSelectFrom">): Date | null {
  return toLocalDay(config.courseSelectFrom);
}

/**
 * True when every lead in the period was received since the application step
 * has been counted, so the period can be shown as leads, applications and
 * sales. A period that starts earlier is shown as leads and sales only.
 */
export function showsFunnel(range: DateRange, config: Pick<HubConfig, "funnelFrom">): boolean {
  const start = funnelStart(config);
  return !start || (range.from != null && range.from >= start);
}

export function inRange(date: Date | null, range: DateRange): boolean {
  if (!range.from && !range.to) return true;
  if (!date) return false;
  if (range.from && date < range.from) return false;
  if (range.to && date >= range.to) return false;
  return true;
}

/**
 * What a table is ranked by. "sale" is the lead to sale rate, used for periods
 * shown as leads and sales only. "application" is the lead to application
 * rate, then the application to sale rate, used when the funnel is shown.
 */
export type RankBy = "sale" | "application";

/** Best rate first, then most leads, then name. */
function ranked<T extends GroupStat>(groups: Iterable<T>, by: RankBy): T[] {
  return [...groups]
    .map(withRates)
    .sort(
      (a, b) =>
        (by === "application" ? b.applicationRate - a.applicationRate || b.saleRate - a.saleRate : b.rate - a.rate) ||
        b.leads - a.leads ||
        a.key.localeCompare(b.key),
    );
}

/**
 * Figures for each group of the given leads: how many there are, how many of
 * them became an application and how many a sale. Worked out as the headline
 * figures are, so the rows add up to them.
 */
function groupStats(leads: Lead[], keyOf: (lead: Lead) => string, by: RankBy = "sale"): GroupStat[] {
  const groups = new Map<string, GroupStat>();
  for (const lead of leads) {
    const key = keyOf(lead).trim();
    // Leave blank and "Not set" out of the ranking; they still count in the totals.
    if (!key || norm(key) === "notset") continue;
    const group = groups.get(key) ?? { key, ...emptyFunnel() };
    countLead(group, lead);
    groups.set(key, group);
  }
  return ranked(groups.values(), by);
}

/** Course names that should not appear in Sales by course. */
function courseLabel(course: string): string | null {
  const key = course.trim();
  if (!key) return null;
  if (norm(key) === "notset" || norm(key) === "na") return null;
  return key;
}

/**
 * Each person's figures, grouped by Zoho user id so two people with the same
 * name stay separate. A lead owned by one person with the call taken by
 * another counts for both.
 */
function teamStats(leads: Lead[], people: Person[], by: RankBy): OwnerStat[] {
  const names = new Map(people.map((person) => [person.id, person.name]));
  const groups = new Map<string, OwnerStat>();
  for (const lead of leads) {
    for (const id of lead.creditIds.length > 0 ? lead.creditIds : [""]) {
      const group = groups.get(id) ?? { id, key: names.get(id) || "Not set", ...emptyFunnel() };
      countLead(group, lead);
      groups.set(id, group);
    }
  }
  return ranked(groups.values(), by);
}

/** The lead's own source name, or "No source set" when none is set. */
export function ownSourceOf(lead: Lead): string {
  return isBlankSource(lead.source) ? "No source set" : lead.source.trim();
}

/**
 * The leads counted in one row of the Lead sources table (such as "Other"),
 * optionally limited to one of the sources that row gathers (such as
 * "No source set"). Newest first. funnel says which set of rows is in use.
 */
export function sourcePartLeads(
  model: HubModel,
  range: DateRange,
  personId: string | null,
  group: string,
  part: string | null = null,
  funnel = false,
): Lead[] {
  return model.leads
    .filter(
      (lead) =>
        (personId == null || lead.creditIds.includes(personId)) &&
        sourceGroupOf(lead, funnel) === group &&
        inRange(lead.created, range) &&
        (part == null || ownSourceOf(lead) === part),
    )
    .sort((a, b) => byCreated(b, a));
}

/**
 * The sources counted together in one row of the Lead sources table, such as
 * "Other", each with its own figures, biggest first. They are worked out as
 * the row is, so they add up to it. Leads with no source are listed as
 * "No source set".
 */
export function sourceBreakdown(
  model: HubModel,
  range: DateRange,
  personId: string | null,
  group: string,
  funnel = false,
): GroupStat[] {
  return groupStats(sourcePartLeads(model, range, personId, group, null, funnel), ownSourceOf).sort(
    (a, b) =>
      b.leads - a.leads ||
      b.applications - a.applications ||
      b.conversions - a.conversions ||
      a.key.localeCompare(b.key),
  );
}

/** A lead source that can be picked to show its leads on their own. */
export interface SourceOption {
  /** The source as reported, or "" for leads with no source set. */
  key: string;
  label: string;
  /** Leads received from this source in the chosen period. */
  leads: number;
  /** Leads received from this source on any date. */
  allTime: number;
  /** When the most recent lead from this source was received. */
  latest: Date | null;
}

/**
 * Every lead source the leads in view have ever come from, biggest first, so
 * a source stays on offer in a period when it sent nothing. Leads with no
 * source set are offered last. With a personId, only that person's leads
 * count. funnel says which set of rows is in use.
 */
export function sourceOptions(
  model: HubModel,
  range: DateRange,
  personId: string | null = null,
  funnel = false,
): SourceOption[] {
  const options = new Map<string, SourceOption>();
  for (const lead of model.leads) {
    if (personId != null && !lead.creditIds.includes(personId)) continue;
    const key = sourceGroupOf(lead, funnel);
    const option = options.get(key) ?? { key, label: key || "No source set", leads: 0, allTime: 0, latest: null };
    option.allTime++;
    if (inRange(lead.created, range)) option.leads++;
    if (lead.created && (!option.latest || lead.created > option.latest)) option.latest = lead.created;
    options.set(key, option);
  }
  return [...options.values()].sort(
    (a, b) => Number(a.key === "") - Number(b.key === "") || b.allTime - a.allTime || a.label.localeCompare(b.label),
  );
}

/** A row of the Lead sources table. */
export interface SourceRow extends GroupStat {
  /** When the most recent lead from this source was received, on any date. */
  latest: Date | null;
}

/**
 * The Lead sources table: the sources that sent leads in the period, ranked,
 * then every other named source the leads in view have ever come from, biggest
 * first, so a source that has gone quiet is still listed with no leads.
 */
export function sourceTable(
  bySource: GroupStat[],
  options: SourceOption[],
  /**
   * The sources listed in the settings, which always get a row, and the name
   * of the "Other" row, which goes last. `first`, when given, is a listed
   * source that goes first whatever its figures.
   */
  grouping: { shown: string[]; other: string; first?: string } = { shown: [], other: "" },
): SourceRow[] {
  const latest = new Map(options.map((option) => [option.key, option.latest]));
  const listed = new Set(bySource.map((row) => row.key));
  const rows: SourceRow[] = [
    ...bySource.map((row) => ({ ...row, latest: latest.get(row.key) ?? null })),
    ...options
      .filter((option) => option.key !== "" && !listed.has(option.key))
      .map((option) => ({ key: option.key, ...emptyFunnel(), latest: option.latest })),
  ];
  if (grouping.shown.length === 0) return rows;
  for (const name of grouping.shown) {
    if (!rows.some((row) => row.key === name)) rows.push({ key: name, ...emptyFunnel(), latest: null });
  }
  const first = grouping.first ?? "";
  return [
    ...rows.filter((row) => first !== "" && row.key === first),
    ...rows.filter((row) => row.key !== grouping.other && !(first !== "" && row.key === first)),
    ...rows.filter((row) => row.key === grouping.other),
  ];
}

/**
 * Report figures for the chosen period: the leads received in it (by
 * Created_Time), how many of those leads became an application and how many
 * of those applications became a sale, whenever that happened. A sale is
 * still counted as an application, so the lead to application rate never
 * falls when an application moves on to a sale. Leads = applications +
 * repeat enquiries + still open, and no figure depends on knowing the date of
 * an application or a sale. With a personId, only that person's leads are
 * included. With a source, only leads in that row of the Lead sources table.
 * rankBy orders the lead source and team rows; "application" is the funnel
 * view, where the application form has a row of its own.
 */
export function summarise(
  model: HubModel,
  range: DateRange,
  personId: string | null = null,
  source: string | null = null,
  rankBy: RankBy = "sale",
): Summary {
  const funnel = rankBy === "application";
  const scoped = model.leads.filter(
    (lead) =>
      (personId == null || lead.creditIds.includes(personId)) &&
      (source == null || sourceGroupOf(lead, funnel) === source),
  );
  const leads = scoped.filter((lead) => inRange(lead.created, range));
  const converted = leads.filter((lead) => lead.result === "converted");

  // A sale counts once under its course. One with Bridging Maths as well counts
  // once more, in the Bridging Maths row; the bridging course bought on its
  // own counts only there.
  const courses = new Map<string, number>();
  const count = (key: string) => courses.set(key, (courses.get(key) ?? 0) + 1);
  let twoCourseSales = 0;
  for (const lead of converted) {
    const extra = lead.extraCourse.trim();
    const key = courseLabel(lead.course);
    const main = key != null && !(extra && norm(key).startsWith(norm(extra)));
    if (main) count(key);
    if (extra) count(extra);
    if (main && extra) twoCourseSales++;
  }

  const applications = leads.filter(hasApplied).length;

  return {
    leads,
    total: leads.length,
    applications,
    conversions: converted.length,
    duplicates: leads.filter((lead) => lead.result === "duplicate").length,
    open: leads.filter((lead) => lead.result === "open").length,
    applicationRate: leads.length ? applications / leads.length : 0,
    saleRate: applications ? converted.length / applications : 0,
    rate: leads.length ? converted.length / leads.length : 0,
    bySource: groupStats(leads, (lead) => sourceGroupOf(lead, funnel), rankBy),
    byOwner: teamStats(leads, model.people, rankBy),
    byCourse: [...courses.entries()]
      .map(([key, count]) => ({ key, conversions: count }))
      .sort((a, b) => b.conversions - a.conversions || a.key.localeCompare(b.key)),
    twoCourseSales,
  };
}

/** A date-only value such as "2026-12-02", read as that day in local time. */
function toLocalDay(value: unknown): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ""));
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

const TASK_ORDER: Record<TaskState, number> = { overdue: 0, today: 1, upcoming: 2, undated: 3, done: 4 };

/** Turns Zoho task records into tasks, marked overdue, due today, upcoming or done as of now. */
export function buildTasks(records: ZohoRecord[], config: HubConfig, now: Date): Task[] {
  const doneStatuses = new Set(config.tasks.completedStatuses.map(norm));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  return records.map((record) => {
    const owner = lookupOf(record.Owner);
    const status = plainValue(record.Status);
    const due = toLocalDay(record.Due_Date);
    const done = doneStatuses.has(norm(status));

    let state: TaskState;
    if (done) state = "done";
    else if (!due) state = "undated";
    else if (due.getTime() < today) state = "overdue";
    else if (due.getTime() === today) state = "today";
    else state = "upcoming";

    return {
      id: String(record.id),
      subject: plainValue(record.Subject) || "(no subject)",
      owner: owner.name,
      ownerId: owner.id,
      due,
      status,
      priority: plainValue(record.Priority),
      relatedTo: lookupOf(record.What_Id).name || lookupOf(record.Who_Id).name,
      closed: done ? (toDate(record.Closed_Time) ?? toDate(record.Modified_Time)) : null,
      state,
    };
  });
}

/**
 * Task figures. Open, overdue and due today are as of now; completed counts
 * the tasks finished inside the date range. With an ownerId, only that
 * person's tasks are counted.
 */
export function summariseTasks(tasks: Task[], range: DateRange, ownerId: string | null = null): TaskSummary {
  const scoped = tasks.filter((task) => ownerId == null || task.ownerId === ownerId);
  const openTasks = scoped
    .filter((task) => task.state !== "done")
    .sort(
      (a, b) =>
        TASK_ORDER[a.state] - TASK_ORDER[b.state] ||
        (a.due?.getTime() ?? 0) - (b.due?.getTime() ?? 0) ||
        a.subject.localeCompare(b.subject),
    );
  const completedTasks = scoped
    .filter((task) => task.state === "done" && inRange(task.closed, range))
    .sort((a, b) => (b.closed?.getTime() ?? 0) - (a.closed?.getTime() ?? 0));

  const owners = new Map<string, OwnerTaskStat>();
  for (const task of [...openTasks, ...completedTasks]) {
    const key = task.owner || "Not set";
    const groupId = task.ownerId || `name:${key}`;
    const group = owners.get(groupId) ?? { id: task.ownerId, key, open: 0, overdue: 0, today: 0, completed: 0 };
    if (task.state === "done") group.completed++;
    else group.open++;
    if (task.state === "overdue") group.overdue++;
    if (task.state === "today") group.today++;
    owners.set(groupId, group);
  }

  return {
    open: openTasks.length,
    overdue: openTasks.filter((task) => task.state === "overdue").length,
    today: openTasks.filter((task) => task.state === "today").length,
    completed: completedTasks.length,
    openTasks,
    completedTasks,
    byOwner: [...owners.values()].sort((a, b) => b.overdue - a.overdue || b.open - a.open || a.key.localeCompare(b.key)),
  };
}

export interface SalesTeam {
  /** The individuals the company view can look at. */
  people: Person[];
  /** Tasks owned by those people. */
  tasks: Task[];
  /** Task owners outside the sales team, whose tasks are not shown. */
  leftOut: { name: string; tasks: number }[];
  /** Names listed in the settings that match no lead owner, call taker, task owner or the signed-in person. */
  notFound: string[];
}

/** True when a Zoho user's name is the listed name, or starts with it as a first name. */
function matchesName(name: string, listed: string): boolean {
  const wanted = norm(listed);
  return wanted !== "" && (norm(name) === wanted || norm(name.trim().split(/\s+/)[0]) === wanted);
}

/**
 * The individuals the company view can look at, and their tasks.
 *
 * With names listed in the settings, the team is those people, found among
 * the lead owners, call takers, task owners and the signed-in person. With
 * none listed, it is everyone who owns a sales lead or was selected to take a
 * call, plus the signed-in person when they own tasks.
 *
 * The CRM's Tasks module is shared with other teams, so tasks owned by anyone
 * else are left out and reported.
 */
export function salesTeam(people: Person[], tasks: Task[], viewer: Person | null, listed: string[] = []): SalesTeam {
  const names = listed.filter((entry) => norm(entry) !== "");
  let members = new Map(people.map((person) => [person.id, person.name]));
  let notFound: string[] = [];

  if (names.length > 0) {
    const known = new Map(members);
    for (const task of tasks) {
      if (task.ownerId && !known.has(task.ownerId)) known.set(task.ownerId, task.owner);
    }
    if (viewer?.id && !known.has(viewer.id)) known.set(viewer.id, viewer.name);
    members = new Map([...known].filter(([, name]) => names.some((entry) => matchesName(name, entry))));
    notFound = names.filter((entry) => ![...members.values()].some((name) => matchesName(name, entry)));
  } else if (viewer?.id && !members.has(viewer.id) && tasks.some((task) => task.ownerId === viewer.id)) {
    members.set(viewer.id, viewer.name || "(no name)");
  }

  const leftOut = new Map<string, { name: string; tasks: number }>();
  const teamTasks: Task[] = [];
  for (const task of tasks) {
    if (members.has(task.ownerId)) {
      teamTasks.push(task);
      continue;
    }
    const key = task.ownerId || `name:${task.owner}`;
    const entry = leftOut.get(key) ?? { name: task.owner || "No owner", tasks: 0 };
    entry.tasks++;
    leftOut.set(key, entry);
  }

  return {
    people: [...members.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
    tasks: teamTasks,
    leftOut: [...leftOut.values()].sort((a, b) => b.tasks - a.tasks || a.name.localeCompare(b.name)),
    notFound,
  };
}
