import { describe, expect, it } from "vitest";
import { HUB_CONFIG, type HubConfig } from "../config/hub";
import { buildChecks } from "./checks";
import { buildSampleData } from "./demo";
import { rangeFor } from "./format";
import { buildModel, detectCourseField, detectStateField, summarise } from "./logic";
import type { HubData, ZohoField, ZohoRecord } from "./types";

const STATE_FIELD: ZohoField = {
  api_name: "Lead_Status",
  field_label: "Lead Status",
  data_type: "picklist",
  pick_list_values: [
    "Waiting On Applicant To Pay",
    "Preparing Enrolment Contract",
    "Pending Applicant To Sign",
    "Totara Setting Up",
    "Enrolled Finished Admissions Process",
    "Applicant Rejected",
  ].map((value) => ({ display_value: value, actual_value: value })),
};
const FIELDS: ZohoField[] = [
  { api_name: "Lead_Source", field_label: "Lead Source", data_type: "picklist" },
  { api_name: "Rating", field_label: "Rating", data_type: "picklist", pick_list_values: [{ actual_value: "Hot" }] },
  STATE_FIELD,
  { api_name: "Course_Motivation", field_label: "Course Motivation", data_type: "textarea" },
  { api_name: "Course", field_label: "Course", data_type: "picklist" },
];

let nextId = 1;
function lead(layout: string, values: Record<string, unknown>): ZohoRecord {
  return { id: String(nextId++), Layout: { id: layout, name: layout }, ...values };
}
const infoRequest = (values: Record<string, unknown>) => lead("Info Request", values);
const applicant = (values: Record<string, unknown>) => lead("Admissions", values);

function model(records: ZohoRecord[], config: HubConfig = HUB_CONFIG) {
  return buildModel({ config, fields: FIELDS, records });
}

describe("conversion rule", () => {
  it("counts an applicant at Pending Applicant To Sign with the same email", () => {
    const result = model([
      infoRequest({ Email: "jo@example.com", Created_Time: "2026-10-01T09:00:00Z" }),
      applicant({ Email: "jo@example.com", Lead_Status: "Pending Applicant To Sign" }),
    ]);
    expect(result.leads).toHaveLength(1);
    expect(result.leads[0].result).toBe("converted");
    expect(result.leads[0].applicant?.state).toBe("Pending Applicant To Sign");
  });

  it("still counts the sale after the applicant moves on to later states", () => {
    for (const state of ["Totara Setting Up", "Enrolled Finished Admissions Process"]) {
      const result = model([infoRequest({ Email: "jo@example.com" }), applicant({ Email: "jo@example.com", Lead_Status: state })]);
      expect(result.leads[0].result).toBe("converted");
    }
  });

  it("does not count states before the contract, or rejected applicants", () => {
    for (const state of ["Waiting On Applicant To Pay", "Preparing Enrolment Contract", "Applicant Rejected"]) {
      const result = model([infoRequest({ Email: "jo@example.com" }), applicant({ Email: "jo@example.com", Lead_Status: state })]);
      expect(result.leads[0].result).toBe("open");
    }
  });

  it("ignores capitals and stray spaces in emails", () => {
    const result = model([
      infoRequest({ Email: "  Jo@Example.com " }),
      applicant({ Email: "jo@example.COM", Lead_Status: "Totara Setting Up" }),
    ]);
    expect(result.leads[0].result).toBe("converted");
  });

  it("ignores spacing and punctuation differences in state names", () => {
    const result = model([
      infoRequest({ Email: "jo@example.com" }),
      applicant({ Email: "jo@example.com", Lead_Status: "Enrolled/Finished  Admissions Process" }),
    ]);
    expect(result.leads[0].result).toBe("converted");
  });

  it("counts one person once and credits the earliest enquiry", () => {
    const result = model([
      infoRequest({ Email: "jo@example.com", First_Name: "Later", Created_Time: "2026-10-20T09:00:00Z" }),
      infoRequest({ Email: "jo@example.com", First_Name: "Earlier", Created_Time: "2026-10-01T09:00:00Z" }),
      applicant({ Email: "jo@example.com", Lead_Status: "Pending Applicant To Sign" }),
      applicant({ Email: "jo@example.com", Lead_Status: "Totara Setting Up" }),
    ]);
    const byName = Object.fromEntries(result.leads.map((entry) => [entry.name, entry.result]));
    expect(byName).toEqual({ Earlier: "converted", Later: "duplicate" });
    expect(result.diagnostics.totals.conversions).toBe(1);
  });

  it("does not match leads that have no email to each other", () => {
    const result = model([infoRequest({ Email: null }), applicant({ Email: "", Lead_Status: "Totara Setting Up" })]);
    expect(result.leads[0].result).toBe("open");
    expect(result.diagnostics.totals.salesLeadsWithoutEmail).toBe(1);
  });

  it("reports converted applicants that have no sales lead instead of counting them", () => {
    const result = model([
      infoRequest({ Email: "someone.else@example.com" }),
      applicant({ Email: "direct@example.com", Lead_Status: "Totara Setting Up" }),
    ]);
    expect(result.diagnostics.totals.conversions).toBe(0);
    expect(result.diagnostics.totals.unmatchedApplicants).toBe(1);
  });

  it("takes the course from the applicant when the person has converted", () => {
    const result = model([
      infoRequest({ Email: "jo@example.com", Course: "HNC" }),
      applicant({ Email: "jo@example.com", Course: "HND", Lead_Status: "Totara Setting Up" }),
    ]);
    expect(result.leads[0].course).toBe("HND");
  });
});

describe("layouts", () => {
  it("treats Info Request and Sales layouts as sales leads and leaves other layouts out", () => {
    const result = model([
      infoRequest({ Email: "a@example.com" }),
      lead("Sales", { Email: "b@example.com" }),
      lead("Standard", { Email: "c@example.com" }),
      applicant({ Email: "d@example.com", Lead_Status: "Verify Documents" }),
    ]);
    expect(result.leads.map((entry) => entry.email).sort()).toEqual(["a@example.com", "b@example.com"]);
    expect(result.diagnostics.layouts.find((layout) => layout.name === "Standard")?.kind).toBe("other");
  });

  it("flags it when records come back without layout names", () => {
    const result = model([
      { id: "1", Email: "jo@example.com" },
      { id: "2", Email: "jo@example.com", Lead_Status: "Totara Setting Up" },
    ]);
    expect(result.diagnostics.layoutInfoMissing).toBe(true);
    expect(result.leads[0].result).toBe("converted");
  });
});

describe("field detection", () => {
  it("finds the Blueprint state field by its picklist values", () => {
    expect(detectStateField(FIELDS, HUB_CONFIG.convertedStates)?.api_name).toBe("Lead_Status");
    expect(detectStateField([FIELDS[0], FIELDS[1]], HUB_CONFIG.convertedStates)).toBeNull();
  });

  it("prefers the field labelled Course and skips long text fields", () => {
    const detected = detectCourseField(FIELDS);
    expect(detected.field?.api_name).toBe("Course");
    expect(detected.candidates.map((field) => field.api_name)).toEqual(["Course"]);
  });

  it("lists converted states that are missing from the picklist", () => {
    const config = { ...HUB_CONFIG, convertedStates: [...HUB_CONFIG.convertedStates, "Graduated"] };
    expect(model([infoRequest({ Email: "a@example.com" })], config).diagnostics.statesNotInPicklist).toEqual(["Graduated"]);
  });
});

describe("report figures", () => {
  const records = [
    infoRequest({ Email: "a@example.com", Lead_Source: "ELCAS", Owner: { name: "Ann" }, Created_Time: "2026-11-10T10:00:00Z" }),
    infoRequest({ Email: "b@example.com", Lead_Source: "ELCAS", Owner: { name: "Ann" }, Created_Time: "2026-11-11T10:00:00Z" }),
    infoRequest({ Email: "c@example.com", Lead_Source: "Google", Owner: { name: "Bob" }, Created_Time: "2026-11-12T10:00:00Z" }),
    infoRequest({ Email: "d@example.com", Lead_Source: "Google", Owner: { name: "Bob" }, Created_Time: "2026-09-01T10:00:00Z" }),
    applicant({ Email: "a@example.com", Course: "HNC", Lead_Status: "Totara Setting Up" }),
    applicant({ Email: "d@example.com", Course: "HND", Lead_Status: "Pending Applicant To Sign" }),
  ];

  it("ranks lead sources by conversion rate with lead counts", () => {
    const summary = summarise(model(records), { from: null, to: null });
    expect(summary.total).toBe(4);
    expect(summary.conversions).toBe(2);
    expect(summary.rate).toBe(0.5);
    expect(summary.bySource).toEqual([
      { key: "ELCAS", leads: 2, conversions: 1, rate: 0.5 },
      { key: "Google", leads: 2, conversions: 1, rate: 0.5 },
    ]);
    expect(summary.byOwner.map((group) => group.key)).toEqual(["Ann", "Bob"]);
    expect(summary.byCourse).toEqual([
      { key: "HNC", conversions: 1 },
      { key: "HND", conversions: 1 },
    ]);
  });

  it("only counts leads received inside the date range", () => {
    const november = { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-12-01T00:00:00Z") };
    const summary = summarise(model(records), november);
    expect(summary.total).toBe(3);
    expect(summary.conversions).toBe(1);
    expect(summary.open).toBe(2);
  });

  it("starts Day, Week, Month and Year at the beginning of the current period", () => {
    // Wednesday 2 December 2026, mid-afternoon.
    const now = new Date(2026, 11, 2, 15, 4);
    expect(rangeFor("day", now)).toEqual({ from: new Date(2026, 11, 2), to: null });
    expect(rangeFor("week", now)).toEqual({ from: new Date(2026, 10, 30), to: null });
    expect(rangeFor("month", now)).toEqual({ from: new Date(2026, 11, 1), to: null });
    expect(rangeFor("year", now)).toEqual({ from: new Date(2026, 0, 1), to: null });
  });

  it("treats Monday as the first day of the week, including on a Sunday", () => {
    expect(rangeFor("week", new Date(2026, 10, 30, 9, 0)).from).toEqual(new Date(2026, 10, 30));
    expect(rangeFor("week", new Date(2026, 11, 6, 23, 0)).from).toEqual(new Date(2026, 10, 30));
  });
});

describe("sample data and setup check", () => {
  const sample = buildSampleData(new Date("2026-12-02T12:00:00Z"));
  const data: HubData = { preview: true, ...sample, userName: "", truncated: false, loadError: null, loadedAt: new Date() };
  const built = buildModel({ config: HUB_CONFIG, fields: sample.fields, records: sample.records });

  it("runs the sample data through the same rules without problems beyond the preview warning", () => {
    expect(built.leads.length).toBeGreaterThan(200);
    expect(built.diagnostics.totals.conversions).toBeGreaterThan(0);
    expect(built.diagnostics.totals.unmatchedApplicants).toBe(7);
    const levels = buildChecks(data, built, HUB_CONFIG).map((check) => check.level);
    expect(levels).not.toContain("problem");
    expect(levels.filter((level) => level === "warn")).toHaveLength(1);
  });

  it("raises problems when the layouts or state field can't be found", () => {
    const renamed = sample.records.map((record) => ({ ...record, Layout: { id: "X", name: "Standard" } }));
    const broken = buildModel({ config: HUB_CONFIG, fields: [], records: renamed });
    const titles = buildChecks({ ...data, preview: false, fields: [], records: renamed }, broken, HUB_CONFIG)
      .filter((check) => check.level === "problem")
      .map((check) => check.title);
    expect(titles).toEqual(["No sales layout found", "No admissions layout found", "The field list could not be read"]);
  });
});
