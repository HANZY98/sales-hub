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

export type LeadResult = "converted" | "duplicate" | "open";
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
  created: Date | null;
  /**
   * When they first moved into Preparing Enrolment Contract (the conversion
   * date). Null when not converted, or when that date could not be read.
   */
  conversionDate: Date | null;
  layoutName: string;
  result: LeadResult;
  /**
   * The matching conversion, when this person has converted. "blueprint" is an
   * Admissions applicant; "historic" is a student from the historic list.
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
    convertedApplicants: number;
    conversions: number;
    unmatchedApplicants: number;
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
    /** Converted people whose Preparing Enrolment date could not be read. */
    conversionsWithoutDate: number;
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
  byOwner: OwnerStat[];
  byCourse: { key: string; conversions: number }[];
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

/**
 * The row of the Lead sources table a source counts in. With sources listed
 * in the settings, that is the listed source or the "Other" row, which also
 * takes leads with no source set. With none listed it is the source itself,
 * or "" when none is set.
 */
export function sourceRow(source: string, config: HubConfig): string {
  const plain = norm(source);
  if (config.shownSources.length > 0) {
    return config.shownSources.find((name) => norm(name) === plain) ?? config.otherSourcesName;
  }
  return plain === "" || plain === "notset" || plain === "none" ? "" : source.trim();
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
  created: Date | null;
  modified: Date | null;
  layoutName: string;
  raw: ZohoRecord;
}

/**
 * Sorts every record into sales leads and applicants, then applies the
 * conversion rule:
 *   an applicant on the admissions layout, at a converted Blueprint state,
 *   with the same email as a sales lead = one conversion.
 * One person is one conversion. The earliest sales lead gets the credit and
 * any later ones for the same email are marked as duplicates.
 *
 * A converted applicant with no matching sales lead at all (a direct
 * application) still counts as one lead and one conversion, so their rate is
 * 100%.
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
  /**
   * Applicant record id → first date they entered Preparing Enrolment Contract.
   * Built from Zoho's timeline (or sample data in the preview).
   */
  conversionDates?: Record<string, string | Date | null | undefined>;
}): HubModel {
  const { config, fields, records } = input;
  const historic = input.historic ?? [];
  const conversionDates = input.conversionDates ?? {};
  const names = config.fields;
  const dateOf = (applicantId: string): Date | null => toDate(conversionDates[applicantId] ?? null);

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
        owner: owner.name,
        ownerId: owner.id,
        callTaker: taker.name,
        creditIds: [],
        course,
        created: toDate(record.Created_Time),
        conversionDate: null,
        layoutName,
        result: "open",
        applicant: null,
        raw: record,
      });
    } else if (kind === "admissions") {
      if (state) stateCounts.set(state, (stateCounts.get(state) ?? 0) + 1);
      const owner = lookupOf(record.Owner);
      applicants.push({
        id: String(record.id),
        name: recordName(record),
        email,
        source: reportedSource(record, source),
        owner: owner.name,
        ownerId: owner.id,
        state,
        converted: isConvertedState(state),
        course,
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
    const convertedOn = dateOf(applicant.id) ?? applicant.modified ?? applicant.created;
    group.forEach((lead, index) => {
      lead.result = index === 0 ? "converted" : "duplicate";
      lead.applicant = { id: applicant.id, state: applicant.state, via: "blueprint" };
      if (index === 0 && applicant.course) lead.course = applicant.course;
      if (index === 0) lead.conversionDate = convertedOn;
    });
    conversions++;
  }

  // Snapshot before direct applications are added, so layout sales figures stay clean.
  const salesLeadCount = salesLeads.length;
  const salesLeadsWithoutEmail = salesLeads.filter((lead) => !lead.email).length;

  // Converted applicants with no matching sales enquiry (direct applications).
  // Each one counts as one lead and one conversion, so the rate for them is 100%.
  let unmatchedApplicants = 0;
  const addDirect = (applicant: Applicant) => {
    salesLeads.push({
      id: applicant.id,
      name: applicant.name,
      email: applicant.email,
      source: applicant.source,
      sourceGroup: sourceRow(applicant.source, config),
      owner: applicant.owner,
      ownerId: applicant.ownerId,
      callTaker: "",
      creditIds: [],
      course: applicant.course,
      created: applicant.created,
      conversionDate: dateOf(applicant.id) ?? applicant.modified ?? applicant.created,
      layoutName: applicant.layoutName,
      result: "converted",
      applicant: { id: applicant.id, state: applicant.state, via: "blueprint" },
      raw: applicant.raw,
    });
    unmatchedApplicants++;
    conversions++;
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
      // Historic list has no Blueprint timeline; Start Date stands in as the conversion date.
      if (index === 0) lead.conversionDate = toDate(student.startDate) ?? lead.conversionDate;
    });
    historicConversions++;
    conversions++;
  }
  const historicUnmatched = historic.length - historicGroups.size;
  const conversionsWithoutDate = salesLeads.filter(
    (lead) => lead.result === "converted" && !lead.conversionDate,
  ).length;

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
        convertedApplicants: convertedByEmail.size,
        conversions,
        unmatchedApplicants,
        salesLeadsWithoutEmail,
        salesLeadsWithCallTaker: callTakers.size,
        sortedBySource,
        sortedByGuess,
        historicStudents: historic.length,
        historicConversions,
        historicUnmatched,
        conversionsWithoutDate,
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

/** Best conversion rate first, then most conversions, then most leads, then name. */
function ranked<T extends GroupStat>(groups: Iterable<T>): T[] {
  return [...groups]
    .map((group) => ({ ...group, rate: group.leads ? group.conversions / group.leads : 0 }))
    .sort(
      (a, b) =>
        b.rate - a.rate || b.conversions - a.conversions || b.leads - a.leads || a.key.localeCompare(b.key),
    );
}

/**
 * Figures for each group, worked out the way the headline figures are: leads
 * are the ones received in the period, conversions are the ones dated in the
 * period, whenever that enquiry was received. So the conversions in the rows
 * add up to the headline, and a group can have conversions with no leads.
 */
function groupStats(leads: Lead[], converted: Lead[], keyOf: (lead: Lead) => string): GroupStat[] {
  const groups = new Map<string, GroupStat>();
  const groupOf = (lead: Lead) => {
    const key = keyOf(lead).trim();
    // Leave blank and "Not set" out of the ranking; they still count in the totals.
    if (!key || norm(key) === "notset") return null;
    const group = groups.get(key) ?? { key, leads: 0, conversions: 0, rate: 0 };
    groups.set(key, group);
    return group;
  };
  for (const lead of leads) {
    const group = groupOf(lead);
    if (group) group.leads++;
  }
  for (const lead of converted) {
    const group = groupOf(lead);
    if (group) group.conversions++;
  }
  return ranked(groups.values());
}

/** Course names that should not appear in Conversions by course. */
function courseLabel(course: string): string | null {
  const key = course.trim();
  if (!key) return null;
  if (norm(key) === "notset" || norm(key) === "na") return null;
  return key;
}

/**
 * Each person's figures, grouped by Zoho user id so two people with the same
 * name stay separate. A lead owned by one person with the call taken by
 * another counts for both. Leads are the ones received in the period and
 * conversions the ones dated in the period, as in the headline figures.
 */
function teamStats(leads: Lead[], converted: Lead[], people: Person[]): OwnerStat[] {
  const names = new Map(people.map((person) => [person.id, person.name]));
  const groups = new Map<string, OwnerStat>();
  const groupsOf = (lead: Lead) =>
    (lead.creditIds.length > 0 ? lead.creditIds : [""]).map((id) => {
      const group = groups.get(id) ?? { id, key: names.get(id) || "Not set", leads: 0, conversions: 0, rate: 0 };
      groups.set(id, group);
      return group;
    });
  for (const lead of leads) for (const group of groupsOf(lead)) group.leads++;
  for (const lead of converted) for (const group of groupsOf(lead)) group.conversions++;
  return ranked(groups.values());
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
): GroupStat[] {
  const scoped = model.leads.filter(
    (lead) => (personId == null || lead.creditIds.includes(personId)) && lead.sourceGroup === group,
  );
  const own = (lead: Lead) => {
    const plain = norm(lead.source);
    return plain === "" || plain === "notset" || plain === "none" ? "No source set" : lead.source.trim();
  };
  return groupStats(
    scoped.filter((lead) => inRange(lead.created, range)),
    scoped.filter((lead) => lead.result === "converted" && inRange(lead.conversionDate, range)),
    own,
  ).sort((a, b) => b.leads - a.leads || b.conversions - a.conversions || a.key.localeCompare(b.key));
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

/** The source a lead is filtered under: its row of the Lead sources table. */
function sourceKeyOf(lead: Lead): string {
  return lead.sourceGroup;
}

/**
 * Every lead source the leads in view have ever come from, biggest first, so
 * a source stays on offer in a period when it sent nothing. Leads with no
 * source set are offered last. With a personId, only that person's leads count.
 */
export function sourceOptions(model: HubModel, range: DateRange, personId: string | null = null): SourceOption[] {
  const options = new Map<string, SourceOption>();
  for (const lead of model.leads) {
    if (personId != null && !lead.creditIds.includes(personId)) continue;
    const key = sourceKeyOf(lead);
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
  /** The sources listed in the settings, which always get a row, and the name of the "Other" row, which goes last. */
  grouping: { shown: string[]; other: string } = { shown: [], other: "" },
): SourceRow[] {
  const latest = new Map(options.map((option) => [option.key, option.latest]));
  const listed = new Set(bySource.map((row) => row.key));
  const rows: SourceRow[] = [
    ...bySource.map((row) => ({ ...row, latest: latest.get(row.key) ?? null })),
    ...options
      .filter((option) => option.key !== "" && !listed.has(option.key))
      .map((option) => ({ key: option.key, leads: 0, conversions: 0, rate: 0, latest: option.latest })),
  ];
  if (grouping.shown.length === 0) return rows;
  for (const name of grouping.shown) {
    if (!rows.some((row) => row.key === name)) rows.push({ key: name, leads: 0, conversions: 0, rate: 0, latest: null });
  }
  return [...rows.filter((row) => row.key !== grouping.other), ...rows.filter((row) => row.key === grouping.other)];
}

/**
 * Report figures for the chosen period. Leads received follow Created_Time.
 * Conversions follow the date the person first entered Preparing Enrolment
 * Contract. With a personId, only that person's leads are included. With a
 * source, only leads from that lead source ("" means no source set).
 */
export function summarise(
  model: HubModel,
  range: DateRange,
  personId: string | null = null,
  source: string | null = null,
): Summary {
  const scoped = model.leads.filter(
    (lead) =>
      (personId == null || lead.creditIds.includes(personId)) && (source == null || sourceKeyOf(lead) === source),
  );
  const leads = scoped.filter((lead) => inRange(lead.created, range));
  const convertedInPeriod = scoped.filter(
    (lead) => lead.result === "converted" && inRange(lead.conversionDate, range),
  );

  const courses = new Map<string, number>();
  for (const lead of convertedInPeriod) {
    const key = courseLabel(lead.course);
    if (!key) continue;
    courses.set(key, (courses.get(key) ?? 0) + 1);
  }

  return {
    leads,
    total: leads.length,
    conversions: convertedInPeriod.length,
    duplicates: leads.filter((lead) => lead.result === "duplicate").length,
    open: leads.filter((lead) => lead.result === "open").length,
    rate: leads.length ? convertedInPeriod.length / leads.length : 0,
    bySource: groupStats(leads, convertedInPeriod, (lead) => lead.sourceGroup),
    byOwner: teamStats(leads, convertedInPeriod, model.people),
    byCourse: [...courses.entries()]
      .map(([key, count]) => ({ key, conversions: count }))
      .sort((a, b) => b.conversions - a.conversions || a.key.localeCompare(b.key)),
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
