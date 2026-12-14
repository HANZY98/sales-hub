/**
 * Saved filters (custom views) on the Leads module that mark a lead source.
 *
 * Every enquiry arrives with the same Lead Source, and a filter saved in Zoho
 * tells them apart: the "ELCAS" filter, for example, looks at the answers in
 * the supporting statement. The hub reads the filter's rule from Zoho and
 * applies it to each lead, so the hub and the filter in Zoho count the same
 * leads, and editing the filter in Zoho changes the hub.
 *
 * No browser or Zoho access in this file, so it can be tested on its own.
 */
import type { ZohoCriteria, ZohoCustomView, ZohoRecord } from "./types";

/** A filter the hub can apply. */
export interface SourceView {
  /** The filter's name in Zoho, which is the lead source its leads are reported under. */
  name: string;
  criteria: ZohoCriteria;
}

export interface SourceViewStatus {
  /** The name listed in the hub settings. */
  name: string;
  /**
   * applied: found and in use. missing: no filter with this name came back.
   * noRule: the filter has no rule of its own. unsupported: its rule uses a
   * comparison the hub can't apply, so it is left out rather than miscounted.
   */
  status: "applied" | "missing" | "noRule" | "unsupported";
  /** The rule in words, when there is one. */
  rule: string;
  /** Comparisons in the rule that the hub can't apply. */
  unsupported: string[];
}

const EMPTY = "${EMPTY}";
const NOT_EMPTY = "${NOTEMPTY}";

const TEXT_COMPARATORS = ["equal", "not_equal", "contains", "not_contains", "starts_with", "ends_with", "in", "not_in"];

/** Lower case with every run of spaces and line breaks as one space, as text is compared. */
function text(value: unknown): string {
  return plain(value).toLowerCase().replace(/\s+/g, " ").trim();
}

/** Zoho values can be text, lookups ({name, id}) or lists. Returns plain text. */
function plain(value: unknown): string {
  if (value == null) return "";
  if (Array.isArray(value)) return value.map(plain).filter(Boolean).join(", ");
  if (typeof value === "object") {
    const object = value as Record<string, unknown>;
    if (object.name != null) return String(object.name);
    if (object.display_value != null) return String(object.display_value);
    return "";
  }
  return String(value);
}

function fieldOf(criteria: ZohoCriteria): string {
  const field = criteria.field;
  if (typeof field === "string") return field;
  return field?.api_name ?? "";
}

function comparatorOf(criteria: ZohoCriteria): string {
  return String(criteria.comparator ?? "").toLowerCase();
}

function isGroup(criteria: ZohoCriteria): boolean {
  return Array.isArray(criteria.group);
}

/** The values of an "in" comparison, which Zoho gives as a list or as comma-separated text. */
function listOf(value: unknown): string[] {
  const values = Array.isArray(value) ? value : String(value ?? "").split(",");
  return values.map(text).filter(Boolean);
}

/** Comparisons in the rule that the hub can't apply. Empty when the whole rule can be applied. */
export function unsupportedIn(criteria: ZohoCriteria): string[] {
  if (isGroup(criteria)) {
    const operator = String(criteria.group_operator ?? "and").toLowerCase();
    const found = (criteria.group ?? []).flatMap(unsupportedIn);
    if (operator !== "and" && operator !== "or") found.push(`grouping "${operator}"`);
    return [...new Set(found)];
  }
  const comparator = comparatorOf(criteria);
  if (!fieldOf(criteria)) return ["a condition with no field"];
  if (!TEXT_COMPARATORS.includes(comparator)) return [comparator || "a condition with no comparison"];
  // Values such as ${TODAY} or ${CURRENTUSER} stand for something only Zoho knows.
  const values = Array.isArray(criteria.value) ? criteria.value : [criteria.value];
  const tokens = values.map((value) => String(value ?? "")).filter((value) => /^\$\{.+\}$/.test(value) && value !== EMPTY && value !== NOT_EMPTY);
  return tokens.length > 0 ? [...new Set(tokens)] : [];
}

/** True when the record meets the rule. Only call with a rule that unsupportedIn passes. */
export function matchesCriteria(record: ZohoRecord, criteria: ZohoCriteria): boolean {
  if (isGroup(criteria)) {
    const parts = criteria.group ?? [];
    if (parts.length === 0) return false;
    return String(criteria.group_operator ?? "and").toLowerCase() === "or"
      ? parts.some((part) => matchesCriteria(record, part))
      : parts.every((part) => matchesCriteria(record, part));
  }
  const actual = text(record[fieldOf(criteria)]);
  const wanted = text(criteria.value);
  const rawValue = typeof criteria.value === "string" ? criteria.value : "";
  switch (comparatorOf(criteria)) {
    case "equal":
      if (rawValue === EMPTY) return actual === "";
      if (rawValue === NOT_EMPTY) return actual !== "";
      return actual === wanted;
    case "not_equal":
      if (rawValue === EMPTY) return actual !== "";
      if (rawValue === NOT_EMPTY) return actual === "";
      return actual !== wanted;
    case "contains":
      return wanted !== "" && actual.includes(wanted);
    case "not_contains":
      return wanted === "" || !actual.includes(wanted);
    case "starts_with":
      return wanted !== "" && actual.startsWith(wanted);
    case "ends_with":
      return wanted !== "" && actual.endsWith(wanted);
    case "in":
      return listOf(criteria.value).includes(actual);
    case "not_in":
      return !listOf(criteria.value).includes(actual);
    default:
      return false;
  }
}

const COMPARATOR_WORDS: Record<string, string> = {
  equal: "is",
  not_equal: "is not",
  contains: "contains",
  not_contains: "does not contain",
  starts_with: "starts with",
  ends_with: "ends with",
  in: "is one of",
  not_in: "is not one of",
};

/** The rule in words, for the Setup check, with line breaks in a value shown as " / ". */
export function describeCriteria(criteria: ZohoCriteria, nested = false): string {
  if (isGroup(criteria)) {
    const joiner = String(criteria.group_operator ?? "and").toLowerCase() === "or" ? " OR " : " AND ";
    const parts = (criteria.group ?? []).map((part) => describeCriteria(part, true));
    const joined = parts.join(joiner);
    return nested && parts.length > 1 ? `(${joined})` : joined;
  }
  const comparator = comparatorOf(criteria);
  const value = Array.isArray(criteria.value) ? criteria.value.map(plain).join(", ") : plain(criteria.value);
  const shown = value === EMPTY ? "empty" : value === NOT_EMPTY ? "not empty" : `"${value.replace(/\s*\n\s*/g, " / ").trim()}"`;
  return `${fieldOf(criteria) || "(no field)"} ${COMPARATOR_WORDS[comparator] ?? comparator} ${shown}`;
}

function nameKey(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

export function viewName(view: ZohoCustomView): string {
  return String(view.display_value || view.name || "").trim();
}

/**
 * Matches the filter names listed in the hub settings to the filters Zoho
 * returned. Capitals, spacing and punctuation in a name are ignored.
 */
export function resolveSourceViews(
  views: ZohoCustomView[],
  wanted: string[],
): { views: SourceView[]; statuses: SourceViewStatus[] } {
  const usable: SourceView[] = [];
  const statuses: SourceViewStatus[] = [];
  for (const listed of wanted) {
    const key = nameKey(listed);
    if (!key) continue;
    const view = views.find((candidate) => nameKey(viewName(candidate)) === key || nameKey(candidate.name) === key);
    if (!view) {
      statuses.push({ name: listed, status: "missing", rule: "", unsupported: [] });
      continue;
    }
    const name = viewName(view) || listed;
    const criteria = view.criteria;
    if (!criteria || (!isGroup(criteria) && !fieldOf(criteria) && !criteria.comparator)) {
      statuses.push({ name, status: "noRule", rule: "", unsupported: [] });
      continue;
    }
    const unsupported = unsupportedIn(criteria);
    const rule = describeCriteria(criteria);
    if (unsupported.length > 0) {
      statuses.push({ name, status: "unsupported", rule, unsupported });
      continue;
    }
    usable.push({ name, criteria });
    statuses.push({ name, status: "applied", rule, unsupported: [] });
  }
  return { views: usable, statuses };
}

/** The filter this lead belongs to, or null when it matches none. The first listed filter wins. */
export function sourceViewOf(record: ZohoRecord, views: SourceView[]): string | null {
  for (const view of views) {
    if (matchesCriteria(record, view.criteria)) return view.name;
  }
  return null;
}
