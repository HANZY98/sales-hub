/**
 * Finds when each converted applicant first entered Preparing Enrolment Contract
 * from Zoho's record timeline. That is the conversion date.
 */
import type { HubConfig } from "../config/hub";
import { classifyLayout, detectStateField, layoutNameOf, norm, plainValue, toDate } from "./logic";
import type { ZohoField, ZohoRecord } from "./types";

const PREPARE_STATE = "Preparing Enrolment Contract";
const CONCURRENCY = 5;
const PER_PAGE = 200;
const CACHE_KEY = "sales-hub-conversion-dates-v1";

export interface ConversionDateMeta {
  requested: number;
  fromTimeline: number;
  fromModified: number;
  missing: number;
  error: string | null;
}

export interface ConversionDateLoad extends ConversionDateMeta {
  /** Applicant id → ISO date/time of first entry to Preparing Enrolment Contract. */
  dates: Record<string, string>;
}

type HttpGet = (request: { url: string; params?: Record<string, string> }) => Promise<unknown>;

function describeError(error: unknown): string {
  if (!error) return "Unknown error";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error && "message" in error) return String((error as { message: unknown }).message);
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function parseBody(response: unknown): { entries: unknown[]; nextPageToken: string | null } {
  let body = response;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return { entries: [], nextPageToken: null };
    }
  }
  if (!body || typeof body !== "object") return { entries: [], nextPageToken: null };
  const row = body as { __timeline?: unknown; data?: unknown; info?: { next_page_token?: string | null } };
  const list = Array.isArray(row.__timeline) ? row.__timeline : Array.isArray(row.data) ? row.data : [];
  return { entries: list, nextPageToken: row.info?.next_page_token ?? null };
}

/** Applicant record ids currently at a converted Blueprint state. */
export function convertedApplicantIds(
  records: ZohoRecord[],
  config: HubConfig,
  fields: ZohoField[] = [],
): { id: string; modified: string | null }[] {
  const stateApi =
    config.fields.state ??
    detectStateField(fields, config.convertedStates)?.api_name ??
    "Application_Status";
  const converted = new Set(config.convertedStates.map(norm));
  const seen = new Map<string, { id: string; modified: string | null }>();

  for (const record of records) {
    if (classifyLayout(layoutNameOf(record), config) !== "admissions") continue;
    const state = plainValue(record[stateApi] ?? record.Lead_Status ?? record.Application_Status);
    if (!state || !converted.has(norm(state))) continue;
    const id = String(record.id);
    if (!id || seen.has(id)) continue;
    const modified =
      record.Modified_Time != null
        ? String(record.Modified_Time)
        : record.Created_Time != null
          ? String(record.Created_Time)
          : null;
    seen.set(id, { id, modified });
  }
  return [...seen.values()];
}

/**
 * Earliest time Application Status / Lead Status moved to Preparing Enrolment
 * Contract. Falls back to the earliest move into any converted state.
 */
export function prepareEnrolmentTime(timeline: unknown, config: HubConfig): string | null {
  const { entries } = parseBody(timeline);
  const prepare = norm(PREPARE_STATE);
  const converted = new Set(config.convertedStates.map(norm));
  let firstPrepare: { time: number; raw: string } | null = null;
  let firstConverted: { time: number; raw: string } | null = null;

  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as {
      audited_time?: string;
      field_history?: { api_name?: string; _value?: { new?: unknown; old?: unknown } }[];
    };
    const when = row.audited_time;
    const time = when ? Date.parse(when) : NaN;
    if (!when || Number.isNaN(time)) continue;
    for (const field of row.field_history ?? []) {
      const api = field.api_name ?? "";
      if (api !== "Application_Status" && api !== "Lead_Status" && !/status/i.test(api)) continue;
      const next = norm(plainValue(field._value?.new));
      if (!next) continue;
      if (next === prepare && (!firstPrepare || time < firstPrepare.time)) firstPrepare = { time, raw: when };
      if (converted.has(next) && (!firstConverted || time < firstConverted.time)) firstConverted = { time, raw: when };
    }
  }
  return firstPrepare?.raw ?? firstConverted?.raw ?? null;
}

async function mapPool<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, Math.max(items.length, 1)) }, () => run()));
  return results;
}

/** Walks the timeline oldest-first and stops when Preparing Enrolment Contract appears. */
async function firstPrepareFromTimeline(
  httpGet: HttpGet,
  moduleName: string,
  recordId: string,
  config: HubConfig,
): Promise<string | null> {
  let pageToken: string | null = null;
  const collected: unknown[] = [];

  for (let page = 0; page < 25; page++) {
    const params: Record<string, string> = {
      per_page: String(PER_PAGE),
      sort_by: "audited_time",
      sort_order: "asc",
    };
    if (pageToken) {
      delete params.per_page;
      params.page_token = pageToken;
    }
    const response = await httpGet({
      url: `https://www.zohoapis.com/crm/v8/${moduleName}/${recordId}/__timeline`,
      params,
    });
    const { entries, nextPageToken } = parseBody(response);
    collected.push(...entries);
    const found = prepareEnrolmentTime({ __timeline: collected }, config);
    if (found) return found;
    if (!nextPageToken || entries.length === 0) break;
    pageToken = nextPageToken;
  }
  return null;
}

function readCache(): Record<string, string> {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { dates?: Record<string, string> };
    return parsed.dates && typeof parsed.dates === "object" ? parsed.dates : {};
  } catch {
    return {};
  }
}

function writeCache(dates: Record<string, string>): void {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ dates, savedAt: Date.now() }));
  } catch {
    // Quota or private mode — ignore.
  }
}

/**
 * Reads each converted applicant's timeline for the first Preparing Enrolment
 * Contract date. Falls back to Modified_Time when the timeline has no such change.
 */
export async function loadConversionDates(
  httpGet: HttpGet,
  moduleName: string,
  records: ZohoRecord[],
  config: HubConfig,
  fields: ZohoField[] = [],
): Promise<ConversionDateLoad> {
  const applicants = convertedApplicantIds(records, config, fields);
  if (applicants.length === 0) {
    return { dates: {}, requested: 0, fromTimeline: 0, fromModified: 0, missing: 0, error: null };
  }

  const cached = readCache();
  const dates: Record<string, string> = {};
  let fromTimeline = 0;
  let fromModified = 0;
  let missing = 0;
  let error: string | null = null;

  const pending = applicants.filter((applicant) => {
    const hit = cached[applicant.id];
    if (hit && toDate(hit)) {
      dates[applicant.id] = hit;
      fromTimeline++;
      return false;
    }
    return true;
  });

  const results = await mapPool(pending, CONCURRENCY, async (applicant) => {
    try {
      const prepared = await firstPrepareFromTimeline(httpGet, moduleName, applicant.id, config);
      if (prepared) return { id: applicant.id, date: prepared, source: "timeline" as const };
      if (applicant.modified && toDate(applicant.modified)) {
        return { id: applicant.id, date: applicant.modified, source: "modified" as const };
      }
      return { id: applicant.id, date: null, source: "missing" as const };
    } catch (caught) {
      if (!error) error = describeError(caught);
      if (applicant.modified && toDate(applicant.modified)) {
        return { id: applicant.id, date: applicant.modified, source: "modified" as const };
      }
      return { id: applicant.id, date: null, source: "missing" as const };
    }
  });

  for (const result of results) {
    if (result.date) {
      dates[result.id] = result.date;
      if (result.source === "timeline") fromTimeline++;
      else fromModified++;
    } else missing++;
  }

  writeCache(dates);
  return { dates, requested: applicants.length, fromTimeline, fromModified, missing, error };
}

/** Preview stand-in: use each converted applicant's Modified_Time as the conversion date. */
export function sampleConversionDates(
  records: ZohoRecord[],
  config: HubConfig,
  fields: ZohoField[] = [],
): Record<string, string> {
  const dates: Record<string, string> = {};
  for (const applicant of convertedApplicantIds(records, config, fields)) {
    if (applicant.modified) dates[applicant.id] = applicant.modified;
  }
  return dates;
}
