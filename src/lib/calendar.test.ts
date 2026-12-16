import { describe, expect, it } from "vitest";
import { HUB_CONFIG } from "../config/hub";
import {
  buildCallSlots,
  isAvailableAt,
  mondayOf,
  parseAvailabilityRecords,
  parseTimeToMinutes,
  preferredContactField,
  slotsForPerson,
  weekdayFromLabel,
} from "./calendar";
import { detectPreferredContactField, type Lead } from "./logic";
import type { ZohoField, ZohoRecord } from "./types";

const FIELDS: ZohoField[] = [
  {
    api_name: "Preferred_Contact_Date_Time",
    field_label: "Preferred Contact Date & Time",
    data_type: "datetime",
  },
  { api_name: "Call_Taken_By", field_label: "Call taken by", data_type: "userlookup" },
];

function lead(values: Partial<Lead> & { raw: ZohoRecord }): Lead {
  return {
    id: values.id ?? values.raw.id,
    name: values.name ?? "Jo Example",
    email: values.email ?? "jo@example.com",
    source: values.source ?? "Website",
    sourceGroup: values.sourceGroup ?? values.source ?? "Website",
    funnelSourceGroup: values.funnelSourceGroup ?? values.sourceGroup ?? values.source ?? "Website",
    extraCourse: values.extraCourse ?? "",
    owner: values.owner ?? "Demi",
    ownerId: values.ownerId ?? "U0",
    callTaker: values.callTaker ?? "",
    creditIds: values.creditIds ?? ["U0"],
    course: values.course ?? "",
    created: values.created ?? new Date("2026-12-01T10:00:00"),
    courseStart: values.courseStart ?? null,
    layoutName: values.layoutName ?? "Sales-Admissions",
    result: values.result ?? "open",
    applicant: values.applicant ?? null,
    raw: values.raw,
  };
}

describe("preferred contact field", () => {
  it("finds Preferred Contact Date & Time by label", () => {
    expect(detectPreferredContactField(FIELDS)?.api_name).toBe("Preferred_Contact_Date_Time");
    expect(preferredContactField(FIELDS, HUB_CONFIG)?.api_name).toBe("Preferred_Contact_Date_Time");
  });

  it("uses an explicit API name from the settings when set", () => {
    const config = {
      ...HUB_CONFIG,
      fields: { ...HUB_CONFIG.fields, preferredContact: "Custom_Call_At" },
    };
    expect(preferredContactField([], config)?.api_name).toBe("Custom_Call_At");
  });
});

describe("availability parsing", () => {
  it("parses weekday names and clock times", () => {
    expect(weekdayFromLabel("Monday")).toBe(1);
    expect(weekdayFromLabel("friday")).toBe(5);
    expect(parseTimeToMinutes("09:00")).toBe(9 * 60);
    expect(parseTimeToMinutes("17:30:00")).toBe(17 * 60 + 30);
  });

  it("builds windows from Call Availability records", () => {
    const windows = parseAvailabilityRecords(
      [
        {
          id: "1",
          Owner: { id: "U0", name: "Demi" },
          Weekday: "Monday",
          Start_Time: "09:00",
          End_Time: "17:00",
        },
      ],
      HUB_CONFIG,
    );
    expect(windows).toEqual([
      expect.objectContaining({
        ownerId: "U0",
        weekday: 1,
        startMinutes: 9 * 60,
        endMinutes: 17 * 60,
      }),
    ]);
  });

  it("treats a slot inside Mon–Fri 09–17 as available", () => {
    const windows = parseAvailabilityRecords(
      [
        {
          id: "1",
          Owner: { id: "U0", name: "Demi" },
          Weekday: "Wednesday",
          Start_Time: "09:00",
          End_Time: "17:00",
        },
      ],
      HUB_CONFIG,
    );
    // Wednesday 2 Dec 2026 10:00 local.
    const start = new Date(2026, 11, 2, 10, 0, 0, 0);
    expect(start.getDay()).toBe(3);
    expect(isAvailableAt(windows, "U0", start, 30)).toBe(true);
    expect(isAvailableAt(windows, "U0", new Date(2026, 11, 2, 16, 45, 0, 0), 30)).toBe(false);
    expect(isAvailableAt(windows, "U0", new Date(2026, 11, 2, 8, 0, 0, 0), 30)).toBe(false);
    expect(isAvailableAt(windows, "U1", start, 30)).toBe(false);
  });
});

describe("call slots", () => {
  it("makes a 30-minute slot from Preferred Contact Date & Time", () => {
    const start = new Date(2026, 11, 2, 10, 0, 0, 0);
    const windows = parseAvailabilityRecords(
      [
        {
          id: "1",
          Owner: { id: "U0", name: "Demi" },
          Weekday: "Wednesday",
          Start_Time: "09:00",
          End_Time: "17:00",
        },
      ],
      HUB_CONFIG,
    );
    const slots = buildCallSlots(
      [
        lead({
          raw: { id: "L1", Preferred_Contact_Date_Time: start.toISOString() },
          ownerId: "U0",
          owner: "Demi",
          creditIds: ["U0"],
        }),
      ],
      FIELDS,
      HUB_CONFIG,
      windows,
    );
    expect(slots).toHaveLength(1);
    expect(slots[0].end.getTime() - slots[0].start.getTime()).toBe(30 * 60_000);
    expect(slots[0].outsideAvailability).toBe(false);
    expect(slots[0].personId).toBe("U0");
  });

  it("flags clashes and outside-availability for the same person", () => {
    const windows = parseAvailabilityRecords(
      [
        {
          id: "1",
          Owner: { id: "U0", name: "Demi" },
          Weekday: "Wednesday",
          Start_Time: "09:00",
          End_Time: "12:00",
        },
      ],
      HUB_CONFIG,
    );
    const slots = buildCallSlots(
      [
        lead({
          id: "L1",
          raw: { id: "L1", Preferred_Contact_Date_Time: new Date(2026, 11, 2, 10, 0).toISOString() },
          ownerId: "U0",
          creditIds: ["U0"],
        }),
        lead({
          id: "L2",
          name: "Other",
          email: "other@example.com",
          raw: { id: "L2", Preferred_Contact_Date_Time: new Date(2026, 11, 2, 10, 15).toISOString() },
          ownerId: "U0",
          creditIds: ["U0"],
        }),
        lead({
          id: "L3",
          name: "Late",
          email: "late@example.com",
          raw: { id: "L3", Preferred_Contact_Date_Time: new Date(2026, 11, 2, 16, 0).toISOString() },
          ownerId: "U0",
          creditIds: ["U0"],
        }),
      ],
      FIELDS,
      HUB_CONFIG,
      windows,
    );
    expect(slots.filter((slot) => slot.clash).map((slot) => slot.leadId).sort()).toEqual(["L1", "L2"]);
    expect(slots.find((slot) => slot.leadId === "L3")?.outsideAvailability).toBe(true);
  });

  it("filters to one person for own view", () => {
    const windows = parseAvailabilityRecords([], HUB_CONFIG);
    const slots = buildCallSlots(
      [
        lead({
          id: "L1",
          raw: { id: "L1", Preferred_Contact_Date_Time: new Date(2026, 11, 2, 10, 0).toISOString() },
          ownerId: "U0",
          creditIds: ["U0"],
        }),
        lead({
          id: "L2",
          name: "Sam",
          email: "sam@example.com",
          raw: { id: "L2", Preferred_Contact_Date_Time: new Date(2026, 11, 2, 11, 0).toISOString() },
          ownerId: "U1",
          owner: "Jonah",
          creditIds: ["U1"],
        }),
      ],
      FIELDS,
      HUB_CONFIG,
      windows,
    );
    expect(slotsForPerson(slots, "U1").map((slot) => slot.leadId)).toEqual(["L2"]);
    expect(slotsForPerson(slots, null)).toHaveLength(2);
  });

  it("starts the week on Monday", () => {
    // Thursday 3 Dec 2026 → Monday 30 Nov 2026.
    expect(mondayOf(new Date(2026, 11, 3))).toEqual(new Date(2026, 10, 30));
  });
});
