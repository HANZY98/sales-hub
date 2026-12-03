/**
 * Calendar rules: turn Preferred Contact Date & Time into 30-minute call slots,
 * and check them against weekly availability windows.
 */
import type { HubConfig } from "../config/hub";
import { startOfDay } from "./format";
import {
  detectPreferredContactField,
  fieldLabel,
  findField,
  toDate,
  type Lead,
  type Person,
} from "./logic";
import type { ZohoField, ZohoRecord } from "./types";

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export interface AvailabilityWindow {
  id: string;
  ownerId: string;
  ownerName: string;
  /** JavaScript getDay(): 0 = Sunday … 6 = Saturday. */
  weekday: number;
  /** Minutes from local midnight. */
  startMinutes: number;
  endMinutes: number;
  raw: ZohoRecord;
}

export interface CallSlot {
  leadId: string;
  name: string;
  email: string;
  start: Date;
  end: Date;
  personId: string;
  personName: string;
  /** True when the slot falls outside that person's weekly availability. */
  outsideAvailability: boolean;
  /** True when another call for the same person overlaps this slot. */
  clash: boolean;
  lead: Lead;
}

export function preferredContactField(fields: ZohoField[], config: HubConfig): ZohoField | null {
  if (config.fields.preferredContact) {
    return findField(fields, config.fields.preferredContact) ?? {
      api_name: config.fields.preferredContact,
      field_label: "Preferred Contact Date & Time",
      data_type: "datetime",
    };
  }
  return detectPreferredContactField(fields);
}

/** Parse "09:00", "09:00:00", or a datetime into minutes from midnight. */
export function parseTimeToMinutes(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    // Zoho sometimes returns minutes or a fraction of a day.
    if (value >= 0 && value < 24) return Math.round(value * 60);
    if (value >= 0 && value < 24 * 60) return Math.round(value);
    return null;
  }
  const text = String(value).trim();
  const clock = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?/);
  if (clock) {
    const hours = Number(clock[1]);
    const minutes = Number(clock[2]);
    if (hours >= 0 && hours < 24 && minutes >= 0 && minutes < 60) return hours * 60 + minutes;
  }
  const date = toDate(text);
  if (date) return date.getHours() * 60 + date.getMinutes();
  return null;
}

export function minutesToTimeString(minutes: number): string {
  const clamped = ((minutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const hours = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

export function weekdayFromLabel(value: unknown): number | null {
  const text = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!text) return null;
  const index = WEEKDAYS.findIndex((day) => day.toLowerCase() === text || day.toLowerCase().startsWith(text.slice(0, 3)));
  if (index >= 0) return index;
  const asNum = Number(text);
  if (asNum >= 0 && asNum <= 6) return asNum;
  if (asNum >= 1 && asNum <= 7) return asNum % 7; // 7 = Sunday in some ISO schemes
  return null;
}

function lookupName(value: unknown): { id: string; name: string } {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const object = value as { id?: unknown; name?: unknown };
    return { id: object.id != null ? String(object.id) : "", name: object.name != null ? String(object.name) : "" };
  }
  if (typeof value === "string" && value && value !== "-None-") return { id: "", name: value };
  return { id: "", name: "" };
}

export function parseAvailabilityRecords(records: ZohoRecord[], config: HubConfig): AvailabilityWindow[] {
  const names = config.availability;
  const windows: AvailabilityWindow[] = [];
  for (const record of records) {
    const owner = lookupName(record[names.owner] ?? record.Owner);
    const weekday = weekdayFromLabel(record[names.weekday]);
    const startMinutes = parseTimeToMinutes(record[names.startTime]);
    const endMinutes = parseTimeToMinutes(record[names.endTime]);
    if (!owner.id && !owner.name) continue;
    if (weekday == null || startMinutes == null || endMinutes == null) continue;
    if (endMinutes <= startMinutes) continue;
    windows.push({
      id: String(record.id),
      ownerId: owner.id,
      ownerName: owner.name,
      weekday,
      startMinutes,
      endMinutes,
      raw: record,
    });
  }
  return windows;
}

/** Who the call is for: call taker when set, otherwise owner. */
export function callPerson(lead: Lead): { id: string; name: string } {
  if (lead.callTaker) {
    const fromCredit = lead.creditIds.find((id) => id !== lead.ownerId) ?? lead.creditIds[0] ?? "";
    return { id: fromCredit || lead.ownerId, name: lead.callTaker };
  }
  return { id: lead.ownerId, name: lead.owner };
}

export function preferredStart(lead: Lead, preferredApi: string | null): Date | null {
  if (!preferredApi) return null;
  return toDate(lead.raw[preferredApi]);
}

export function isAvailableAt(
  windows: AvailabilityWindow[],
  personId: string,
  start: Date,
  slotMinutes: number,
): boolean {
  if (!personId) return false;
  const weekday = start.getDay();
  const startMinutes = start.getHours() * 60 + start.getMinutes();
  const endMinutes = startMinutes + slotMinutes;
  const mine = windows.filter((window) => window.ownerId === personId && window.weekday === weekday);
  if (mine.length === 0) return false;
  return mine.some((window) => startMinutes >= window.startMinutes && endMinutes <= window.endMinutes);
}

export function buildCallSlots(
  leads: Lead[],
  fields: ZohoField[],
  config: HubConfig,
  windows: AvailabilityWindow[],
): CallSlot[] {
  const preferred = preferredContactField(fields, config);
  const api = preferred?.api_name ?? null;
  const slotMinutes = config.calendar.slotMinutes;
  const slots: CallSlot[] = [];

  for (const lead of leads) {
    const start = preferredStart(lead, api);
    if (!start) continue;
    const person = callPerson(lead);
    if (!person.id && !person.name) continue;
    const end = new Date(start.getTime() + slotMinutes * 60_000);
    slots.push({
      leadId: lead.id,
      name: lead.name,
      email: lead.email,
      start,
      end,
      personId: person.id,
      personName: person.name,
      outsideAvailability: person.id ? !isAvailableAt(windows, person.id, start, slotMinutes) : true,
      clash: false,
      lead,
    });
  }

  slots.sort((a, b) => a.start.getTime() - b.start.getTime());
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i];
      const b = slots[j];
      if (a.personId && a.personId === b.personId && a.start < b.end && b.start < a.end) {
        a.clash = true;
        b.clash = true;
      }
    }
  }
  return slots;
}

export function slotsForPerson(slots: CallSlot[], personId: string | null): CallSlot[] {
  if (personId == null) return slots;
  return slots.filter((slot) => slot.personId === personId);
}

export function slotsInWeek(slots: CallSlot[], weekStart: Date): CallSlot[] {
  const from = startOfDay(weekStart);
  const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 7);
  return slots.filter((slot) => slot.start >= from && slot.start < to);
}

/** Monday 00:00 of the week containing `date` (local). */
export function mondayOf(date: Date): Date {
  const day = startOfDay(date);
  const daysSinceMonday = (day.getDay() + 6) % 7;
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - daysSinceMonday);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Half-hour starts from the earliest window (or 8:00) to the latest (or 18:00). */
export function gridHours(windows: AvailabilityWindow[]): { startMinutes: number; endMinutes: number } {
  if (windows.length === 0) return { startMinutes: 8 * 60, endMinutes: 18 * 60 };
  const startMinutes = Math.min(...windows.map((window) => window.startMinutes), 8 * 60);
  const endMinutes = Math.max(...windows.map((window) => window.endMinutes), 18 * 60);
  return {
    startMinutes: Math.floor(startMinutes / 30) * 30,
    endMinutes: Math.ceil(endMinutes / 30) * 30,
  };
}

export function slotStarts(startMinutes: number, endMinutes: number, slotMinutes: number): number[] {
  const out: number[] = [];
  for (let m = startMinutes; m + slotMinutes <= endMinutes; m += slotMinutes) out.push(m);
  return out;
}

export function dateAtMinutes(day: Date, minutes: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / 60), minutes % 60, 0, 0);
}

/** Open sales leads for this person that have no preferred contact time yet. */
export function bookableLeads(leads: Lead[], fields: ZohoField[], config: HubConfig, personId: string): Lead[] {
  const preferred = preferredContactField(fields, config);
  const api = preferred?.api_name ?? null;
  return leads.filter((lead) => {
    if (lead.result === "duplicate") return false;
    if (!lead.creditIds.includes(personId) && lead.ownerId !== personId) return false;
    if (api && preferredStart(lead, api)) return false;
    return true;
  });
}

export function windowsForOwner(windows: AvailabilityWindow[], ownerId: string): AvailabilityWindow[] {
  return windows.filter((window) => window.ownerId === ownerId).sort((a, b) => a.weekday - b.weekday || a.startMinutes - b.startMinutes);
}

/** Default Mon–Fri 09:00–17:00 windows for sample / empty schedules. */
export function defaultWeekdayWindows(owner: Person): Omit<AvailabilityWindow, "id" | "raw">[] {
  return [1, 2, 3, 4, 5].map((weekday) => ({
    ownerId: owner.id,
    ownerName: owner.name,
    weekday,
    startMinutes: 9 * 60,
    endMinutes: 17 * 60,
  }));
}

export function preferredContactLabel(fields: ZohoField[], config: HubConfig): string {
  const field = preferredContactField(fields, config);
  return field ? fieldLabel(field) : "Preferred Contact Date & Time";
}
