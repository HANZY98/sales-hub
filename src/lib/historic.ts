/**
 * Historic students, used as a second conversion source alongside the
 * Admissions Blueprint. Personal details are never stored here: only
 * SHA-256 fingerprints of email, phone and full name, plus the course.
 *
 * The real list is built on this computer from Students.xlsx by
 * `npm run prepare:historic` and is empty in the public repo.
 */
import historicFile from "../data/historic-students.json";
import { sha256 } from "./sha256";

export interface HistoricStudent {
  /** SHA-256 of the email in lower case with no spaces, or "" when none. */
  emailHash: string;
  /** SHA-256 of the normalised phone digits, or "" when none. */
  phoneHash: string;
  /** SHA-256 of the normalised full name, or "" when none. */
  nameHash: string;
  /** Course taken from the student list. "N/A" is stored as "". */
  course: string;
  /**
   * Course start date from the spreadsheet (ISO date), used as the conversion
   * date when there is no Blueprint timeline. Empty when unknown.
   */
  startDate?: string;
}

export interface HistoricData {
  generatedAt: string | null;
  source: string;
  students: HistoricStudent[];
}

function normName(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function normEmail(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

/** Digits only, UK numbers without a leading 0 or 44 so 07… and +44 7… match. */
export function normPhone(value: unknown): string {
  let digits = String(value ?? "").replace(/\D+/g, "");
  if (digits.startsWith("44") && digits.length >= 11) digits = digits.slice(2);
  if (digits.startsWith("0") && digits.length >= 10) digits = digits.slice(1);
  return digits;
}

export function hashEmail(value: unknown): string {
  const email = normEmail(value);
  return email ? sha256(email) : "";
}

export function hashPhone(value: unknown): string {
  const phone = normPhone(value);
  return phone ? sha256(phone) : "";
}

export function hashName(value: unknown): string {
  const name = normName(value);
  return name ? sha256(name) : "";
}

export function loadHistoricStudents(): HistoricData {
  const data = historicFile as HistoricData;
  return {
    generatedAt: data.generatedAt ?? null,
    source: data.source || "none",
    students: Array.isArray(data.students) ? data.students : [],
  };
}
