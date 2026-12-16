import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { HUB_CONFIG, type HubConfig } from "../config/hub";
import { buildChecks } from "./checks";
import { buildSampleData } from "./demo";
import { rangeFor } from "./format";
import { hashEmail, hashName, hashPhone } from "./historic";
import {
  buildModel,
  buildTasks,
  detectCallTakerField,
  detectCourseField,
  detectStateField,
  funnelShownSources,
  funnelStart,
  resolveAccess,
  salesTeam,
  showsFunnel,
  sourceBreakdown,
  sourceOptions,
  sourcePartLeads,
  sourceTable,
  summarise,
  summariseTasks,
} from "./logic";
import type { HubData, Viewer, ZohoField, ZohoRecord } from "./types";
import { sha256 } from "./sha256";
import { toViewer } from "./zoho";

const STATE_FIELD: ZohoField = {
  api_name: "Lead_Status",
  field_label: "Lead Status",
  data_type: "picklist",
  pick_list_values: [
    "Waiting On Applicant To Pay",
    "Preparing Enrolment Contract",
    "Pending Applicant To Sign",
    "Totara Setting Up",
    "Enrole/Finished Admissions Process",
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
// The CRM's two real layout names.
const infoRequest = (values: Record<string, unknown>) => lead("Sales-Admissions", values);
const applicant = (values: Record<string, unknown>) => lead("Admissions NEW", values);

/**
 * The real settings, but with every lead source listed on its own rather than
 * gathered under "Other", so the tests can use any source name.
 */
const EVERY_SOURCE: HubConfig = { ...HUB_CONFIG, shownSources: [] };

function model(records: ZohoRecord[], config: HubConfig = EVERY_SOURCE) {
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
    for (const state of [
      "Preparing Enrolment Contract",
      "Pending Applicant To Sign",
      "Totara Setting Up",
      "Enrole/Finished Admissions Process",
      "Enrole Finished Admissions Process",
    ]) {
      const result = model([infoRequest({ Email: "jo@example.com" }), applicant({ Email: "jo@example.com", Lead_Status: state })]);
      expect(result.leads[0].result).toBe("converted");
    }
  });

  it("counts states before preparing the contract, and rejected applicants, as an application but not a sale", () => {
    for (const state of ["Waiting On Applicant To Pay", "Invoice Needed", "Applicant Rejected"]) {
      const result = model([
        infoRequest({ Email: "jo@example.com", Created_Time: "2026-11-12T09:00:00Z" }),
        applicant({ Email: "jo@example.com", Lead_Status: state, Created_Time: "2026-11-20T09:00:00Z" }),
      ]);
      expect(result.leads).toHaveLength(1);
      expect(result.leads[0]).toMatchObject({ result: "applied", applicant: { via: "blueprint", state } });
      expect(result.diagnostics.totals).toMatchObject({ applications: 1, conversions: 0 });
    }
  });

  it("leaves a lead received before the application step was recorded as it was", () => {
    // An October enquiry whose application is not a sale yet stays open; one at a sale state is still a sale.
    const result = model([
      infoRequest({ Email: "jo@example.com", Created_Time: "2026-10-20T09:00:00Z" }),
      applicant({ Email: "jo@example.com", Lead_Status: "Waiting On Applicant To Pay", Created_Time: "2026-11-20T09:00:00Z" }),
      infoRequest({ Email: "sam@example.com", Created_Time: "2026-10-21T09:00:00Z" }),
      applicant({ Email: "sam@example.com", Lead_Status: "Totara Setting Up", Created_Time: "2026-11-21T09:00:00Z" }),
    ]);
    expect(Object.fromEntries(result.leads.map((entry) => [entry.email, entry.result]))).toEqual({
      "jo@example.com": "open",
      "sam@example.com": "converted",
    });
    expect(result.diagnostics.totals).toMatchObject({ applications: 1, conversions: 1, applicationsBeforeFunnel: 1 });

    // The start date is 10 November: an enquiry or a direct application from the 9th is left as it was too.
    const ninth = model([
      infoRequest({ Email: "jo@example.com", Created_Time: "2026-11-09T09:00:00Z" }),
      applicant({ Email: "jo@example.com", Lead_Status: "Waiting On Applicant To Pay", Created_Time: "2026-11-20T09:00:00Z" }),
      applicant({ Email: "direct@example.com", Lead_Status: "Waiting On Applicant To Pay", Created_Time: "2026-11-09T10:00:00Z" }),
    ]);
    expect(ninth.leads.map((entry) => `${entry.email} ${entry.result}`)).toEqual(["jo@example.com open"]);

    // With no start date in the settings, the application step is counted for every lead.
    const always = model(
      [
        infoRequest({ Email: "jo@example.com", Created_Time: "2026-10-20T09:00:00Z" }),
        applicant({ Email: "jo@example.com", Lead_Status: "Waiting On Applicant To Pay" }),
      ],
      { ...EVERY_SOURCE, funnelFrom: "" },
    );
    expect(always.leads[0].result).toBe("applied");
  });

  it("counts an applicant with no sales enquiry as one lead and one application, and leaves out one with no state", () => {
    const result = model([
      applicant({ id: "A1", Email: "direct@example.com", Lead_Status: "Waiting On Applicant To Pay", Created_Time: "2026-11-12T09:00:00Z" }),
      applicant({ id: "A2", Email: "blank@example.com", Lead_Status: null, Created_Time: "2026-11-13T09:00:00Z" }),
    ]);
    expect(result.leads.map((entry) => `${entry.id} ${entry.result}`)).toEqual(["A1 applied"]);
    // Its record has no Lead Source, so it is reported as coming in through the application form.
    expect(result.leads[0].source).toBe("Application Form");
    expect(result.diagnostics.totals).toMatchObject({
      applications: 1,
      conversions: 0,
      unmatchedApplications: 1,
      applicantsWithoutState: 1,
    });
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
      applicant({ Email: "jo@example.com", Lead_Status: "Enrole / Finished  Admissions Process" }),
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

  it("does not match blank-email sales leads to blank-email applicants", () => {
    const result = model([
      infoRequest({ id: "S1", Email: null }),
      applicant({ id: "A1", Email: "", Lead_Status: "Totara Setting Up" }),
    ]);
    expect(result.leads.find((entry) => entry.id === "S1")?.result).toBe("open");
    expect(result.leads.find((entry) => entry.id === "A1")).toMatchObject({
      result: "converted",
      applicant: { via: "blueprint", state: "Totara Setting Up" },
    });
    expect(result.diagnostics.totals).toMatchObject({ conversions: 1, unmatchedApplicants: 1, salesLeadsWithoutEmail: 1 });
  });

  it("counts a converted applicant with no sales enquiry as one lead and one conversion", () => {
    const result = model([
      infoRequest({ Email: "someone.else@example.com" }),
      applicant({
        id: "A1",
        Email: "direct@example.com",
        Course: "HNC",
        Lead_Source: "Application Form",
        Owner: { name: "Admissions Team", id: "U9" },
        Lead_Status: "Totara Setting Up",
        Created_Time: "2026-06-01T10:00:00Z",
      }),
      applicant({
        id: "A2",
        Email: "",
        Course: "HND",
        Lead_Status: "Pending Applicant To Sign",
        Created_Time: "2026-07-01T10:00:00Z",
      }),
    ]);
    expect(result.diagnostics.totals).toMatchObject({ conversions: 2, unmatchedApplicants: 2 });
    const summary = summarise(result, { from: null, to: null });
    expect(summary).toMatchObject({ total: 3, conversions: 2 });
    const direct = summary.leads.filter((entry) => entry.email === "direct@example.com");
    expect(direct).toHaveLength(1);
    expect(direct[0]).toMatchObject({
      result: "converted",
      course: "HNC",
      source: "Application Form",
      owner: "Admissions Team",
      applicant: { via: "blueprint", state: "Totara Setting Up" },
    });
    expect(summary.byCourse).toEqual([
      { key: "HNC", conversions: 1 },
      { key: "HND", conversions: 1 },
    ]);
  });

  it("takes the course from the applicant when the person has converted", () => {
    const result = model([
      infoRequest({ Email: "jo@example.com", Course: "HNC" }),
      applicant({ Email: "jo@example.com", Course: "HND", Lead_Status: "Totara Setting Up" }),
    ]);
    expect(result.leads[0].course).toBe("HND");
  });

  it("from November, takes the course from Course Select and counts a ticked Bridging Maths box as well", () => {
    const built = model([
      infoRequest({ Email: "a@example.com", Course: "Old Course", Created_Time: "2026-11-05T10:00:00Z" }),
      applicant({
        Email: "a@example.com",
        Course: null,
        Course_Select: "HNC in Electrical and Electronic Engineering",
        Bridging_Maths_NEW: ["Bridging Maths (£195 with any HNC or Top Up HND engineering course)"],
        Lead_Status: "Totara Setting Up",
        Created_Time: "2026-11-20T10:00:00Z",
      }),
      infoRequest({ Email: "b@example.com", Created_Time: "2026-11-06T10:00:00Z" }),
      applicant({
        Email: "b@example.com",
        Course_Select: "Bridging Maths Course",
        Bridging_Maths_NEW: [],
        Lead_Status: "Enrole/Finished Admissions Process",
        Created_Time: "2026-11-21T10:00:00Z",
      }),
      // Before November: the Course Select field is ignored and Bridging Maths is not counted.
      infoRequest({ Email: "c@example.com", Course: "HNC", Created_Time: "2026-10-15T10:00:00Z" }),
      applicant({
        Email: "c@example.com",
        Course: "HND",
        Course_Select: "Top up HND in Mechanical Engineering",
        Bridging_Maths_NEW: ["Bridging Maths (£195 with any HNC or Top Up HND engineering course)"],
        Lead_Status: "Totara Setting Up",
        Created_Time: "2026-11-01T10:00:00Z",
      }),
    ]);
    const a = built.leads.find((lead) => lead.email === "a@example.com")!;
    const b = built.leads.find((lead) => lead.email === "b@example.com")!;
    const c = built.leads.find((lead) => lead.email === "c@example.com")!;
    expect(a).toMatchObject({
      course: "HNC in Electrical and Electronic Engineering",
      extraCourse: "Bridging Maths",
      result: "converted",
    });
    expect(b).toMatchObject({ course: "Bridging Maths Course", extraCourse: "Bridging Maths", result: "converted" });
    expect(c).toMatchObject({ course: "HND", extraCourse: "", result: "converted" });

    const november = summarise(built, { from: new Date(2026, 10, 1), to: null });
    expect(november.byCourse).toEqual([
      { key: "Bridging Maths", conversions: 2 },
      { key: "HNC in Electrical and Electronic Engineering", conversions: 1 },
    ]);
    expect(november.twoCourseSales).toBe(1);
    expect(november.conversions).toBe(2);

    const october = summarise(built, { from: new Date(2026, 9, 1), to: new Date(2026, 10, 1) });
    expect(october.byCourse).toEqual([{ key: "HND", conversions: 1 }]);
    expect(october.twoCourseSales).toBe(0);
  });
});

describe("layouts", () => {
  it("treats Sales-Admissions as sales leads and Admissions NEW as applicants, whatever the capitals", () => {
    const result = model([
      lead("Sales-Admissions", { Email: "a@example.com" }),
      lead("sales-admissions", { Email: "b@example.com" }),
      lead("Standard", { Email: "c@example.com" }),
      lead("Admissions NEW", { Email: "d@example.com", Lead_Status: "Verify Documents" }),
      lead("Admissions New", { Email: "a@example.com", Lead_Status: "Totara Setting Up" }),
    ]);
    expect(result.leads.map((entry) => `${entry.email} ${entry.result}`).sort()).toEqual([
      "a@example.com converted",
      "b@example.com open",
    ]);
    expect(result.diagnostics.totals).toMatchObject({ salesLeads: 2, applicants: 2 });
    expect(result.diagnostics.layouts.find((layout) => layout.name === "Standard")?.kind).toBe("other");
  });

  it("sorts leads by lead source when their layout name is not recognised", () => {
    const result = model([
      lead("Standard", { Email: "jo@example.com", Lead_Source: "Information Requests" }),
      lead("Standard", { Email: "jo@example.com", Lead_Source: "Application Form", Lead_Status: "Totara Setting Up" }),
      lead("Standard", { Email: "sam@example.com", Lead_Source: "Application Form", Lead_Status: "Verify Documents" }),
      lead("Standard", { Email: "other@example.com", Lead_Source: "Trade Show" }),
    ]);
    expect(result.leads.map((entry) => `${entry.email} ${entry.result}`)).toEqual(["jo@example.com converted"]);
    expect(result.diagnostics.totals).toMatchObject({ salesLeads: 1, applicants: 2, sortedBySource: 3, sortedByGuess: 0 });
    expect(result.diagnostics.layouts).toEqual([
      { name: "Standard", kind: "admissions", records: 2 },
      { name: "Standard", kind: "sales", records: 1 },
      { name: "Standard", kind: "other", records: 1 },
    ]);
    expect(result.diagnostics.groups).toEqual([
      { layout: "Standard", source: "Application Form", kind: "admissions", records: 2 },
      { layout: "Standard", source: "Information Requests", kind: "sales", records: 1 },
      { layout: "Standard", source: "Trade Show", kind: "other", records: 1 },
    ]);
  });

  it("lets a recognised layout win over the lead source", () => {
    // Someone who enquired and now sits on the admissions layout is an applicant.
    const result = model([
      infoRequest({ Email: "jo@example.com", Lead_Source: "Application Form" }),
      applicant({ Email: "jo@example.com", Lead_Source: "Information Requests", Lead_Status: "Totara Setting Up" }),
    ]);
    expect(result.leads).toHaveLength(1);
    expect(result.leads[0].result).toBe("converted");
    expect(result.diagnostics.totals.sortedBySource).toBe(0);
  });

  it("uses the lead source when Zoho sends no layout names at all", () => {
    const result = model([
      { id: "1", Email: "jo@example.com", Lead_Source: "Information Requests" },
      { id: "2", Email: "jo@example.com", Lead_Source: "Application Form", Lead_Status: "Verify Documents" },
    ]);
    expect(result.diagnostics.totals).toMatchObject({ salesLeads: 1, applicants: 1, sortedByGuess: 0 });
    expect(result.leads[0].result).toBe("open");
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
    applicant({ Email: "a@example.com", Course: "HNC", Lead_Status: "Totara Setting Up", Modified_Time: "2026-11-15T10:00:00Z" }),
    applicant({ Email: "d@example.com", Course: "HND", Lead_Status: "Pending Applicant To Sign", Modified_Time: "2026-09-20T10:00:00Z" }),
  ];

  it("ranks lead sources by conversion rate with lead counts", () => {
    const summary = summarise(model(records), { from: null, to: null });
    expect(summary.total).toBe(4);
    expect(summary.conversions).toBe(2);
    expect(summary.rate).toBe(0.5);
    expect(summary.bySource).toMatchObject([
      { key: "ELCAS", leads: 2, conversions: 1, rate: 0.5 },
      { key: "Google", leads: 2, conversions: 1, rate: 0.5 },
    ]);
    expect(summary.byOwner.map((group) => group.key)).toEqual(["Ann", "Bob"]);
    expect(summary.byCourse).toEqual([
      { key: "HNC", conversions: 1 },
      { key: "HND", conversions: 1 },
    ]);
  });

  it("limits every figure to one lead source when a source is picked", () => {
    const summary = summarise(model(records), { from: null, to: null }, null, "ELCAS");
    expect(summary.total).toBe(2);
    expect(summary.conversions).toBe(1);
    expect(summary.open).toBe(1);
    expect(summary.leads.map((lead) => lead.source)).toEqual(["ELCAS", "ELCAS"]);
    expect(summary.bySource).toMatchObject([{ key: "ELCAS", leads: 2, conversions: 1, rate: 0.5 }]);
    expect(summary.byOwner.map((group) => group.key)).toEqual(["Ann"]);
    expect(summary.byCourse).toEqual([{ key: "HNC", conversions: 1 }]);
  });

  it("keeps a lead source on offer in a period when it sent no leads", () => {
    const built = model([
      ...records,
      infoRequest({ Email: "e@example.com", Lead_Source: "", Created_Time: "2026-11-20T10:00:00Z" }),
      infoRequest({ Email: "f@example.com", Lead_Source: "Not set", Created_Time: "2026-11-21T10:00:00Z" }),
      infoRequest({ Email: "g@example.com", Lead_Source: "Info Request", Created_Time: "2025-03-04T10:00:00Z" }),
    ]);
    const november = { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-12-01T00:00:00Z") };
    expect(sourceOptions(built, november)).toEqual([
      { key: "ELCAS", label: "ELCAS", leads: 2, allTime: 2, latest: new Date("2026-11-11T10:00:00Z") },
      { key: "Google", label: "Google", leads: 1, allTime: 2, latest: new Date("2026-11-12T10:00:00Z") },
      // Sources that are the same thing are offered once, under the reported name.
      { key: "Information Requests", label: "Information Requests", leads: 0, allTime: 1, latest: new Date("2025-03-04T10:00:00Z") },
      // Blank and "Not set" are one choice, offered last however many leads it has.
      { key: "", label: "No source set", leads: 2, allTime: 2, latest: new Date("2026-11-21T10:00:00Z") },
    ]);

    const none = summarise(built, november, null, "Information Requests");
    expect(none.total).toBe(0);
    expect(none.leads).toEqual([]);
    expect(summarise(built, { from: null, to: null }, null, "Information Requests").total).toBe(1);
    expect(summarise(built, november, null, "").total).toBe(2);
    // No source picked is every lead, as before.
    expect(summarise(built, november).total).toBe(5);
  });

  it("lists a quiet lead source under the ranked ones, with no leads", () => {
    const built = model([
      ...records,
      infoRequest({ Email: "e@example.com", Lead_Source: "", Created_Time: "2026-11-20T10:00:00Z" }),
      infoRequest({ Email: "g@example.com", Lead_Source: "Info Request", Created_Time: "2025-03-04T10:00:00Z" }),
      infoRequest({ Email: "h@example.com", Lead_Source: "Reed", Created_Time: "2025-03-05T10:00:00Z" }),
      infoRequest({ Email: "i@example.com", Lead_Source: "Reed", Created_Time: "2025-06-01T10:00:00Z" }),
    ]);
    const november = { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-12-01T00:00:00Z") };
    expect(sourceTable(summarise(built, november).bySource, sourceOptions(built, november))).toMatchObject([
      { key: "ELCAS", leads: 2, conversions: 1, rate: 0.5, latest: new Date("2026-11-11T10:00:00Z") },
      { key: "Google", leads: 1, conversions: 0, rate: 0, latest: new Date("2026-11-12T10:00:00Z") },
      // Nothing received in November: listed after the ranked sources, biggest first. Leads with no source are left out.
      { key: "Reed", leads: 0, conversions: 0, rate: 0, latest: new Date("2025-06-01T10:00:00Z") },
      { key: "Information Requests", leads: 0, conversions: 0, rate: 0, latest: new Date("2025-03-04T10:00:00Z") },
    ]);
  });

  it("lists only the sources named in the settings and gathers the rest, and leads with no source, under Other", () => {
    const grouped: HubConfig = { ...HUB_CONFIG, shownSources: ["Information Requests", "Level 3", "ELCAS"], otherSourcesName: "Other" };
    const built = model(
      [
        infoRequest({ Email: "a@example.com", Lead_Source: "ELCAS", Created_Time: "2026-11-10T10:00:00Z" }),
        infoRequest({ Email: "b@example.com", Lead_Source: "Info Request", Created_Time: "2026-11-11T10:00:00Z" }),
        infoRequest({ Email: "c@example.com", Lead_Source: "Reed", Created_Time: "2026-11-12T10:00:00Z" }),
        infoRequest({ Email: "d@example.com", Lead_Source: "FB Lead", Created_Time: "2026-11-13T10:00:00Z" }),
        infoRequest({ Email: "e@example.com", Lead_Source: "", Created_Time: "2026-11-14T10:00:00Z" }),
        infoRequest({ Email: "f@example.com", Lead_Source: "Level 3 to 4", Created_Time: "2025-02-01T10:00:00Z" }),
        applicant({ Email: "c@example.com", Lead_Status: "Totara Setting Up", Modified_Time: "2026-11-25T10:00:00Z" }),
      ],
      grouped,
    );
    const november = { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-12-01T00:00:00Z") };
    const summary = summarise(built, november);
    expect(summary.bySource).toMatchObject([
      { key: "Other", leads: 3, conversions: 1, rate: 1 / 3 },
      { key: "ELCAS", leads: 1, conversions: 0, rate: 0 },
      { key: "Information Requests", leads: 1, conversions: 0, rate: 0 },
    ]);
    // Every lead is in a row, so the rows add up to the leads received.
    expect(summary.bySource.reduce((sum, row) => sum + row.leads, 0)).toBe(summary.total);

    // Each named source always has a row, in rank order, and Other is last however well it converts.
    const table = sourceTable(summary.bySource, sourceOptions(built, november), { shown: grouped.shownSources, other: "Other" });
    expect(table.map((row) => [row.key, row.leads])).toEqual([
      ["ELCAS", 1],
      ["Information Requests", 1],
      ["Level 3", 0],
      ["Other", 3],
    ]);

    // Other drops down to the sources counted in it, biggest first, and they add up to its row.
    const parts = sourceBreakdown(built, november, null, "Other");
    expect(parts).toMatchObject([
      { key: "Reed", leads: 1, conversions: 1, rate: 1 },
      { key: "FB Lead", leads: 1, conversions: 0, rate: 0 },
      { key: "No source set", leads: 1, conversions: 0, rate: 0 },
    ]);
    expect(parts.reduce((sum, part) => sum + part.leads, 0)).toBe(3);
    expect(sourceBreakdown(built, { from: null, to: null }, null, "Other").map((part) => part.key)).toContain("Level 3 to 4");
    // A part of Other drops down to its leads.
    expect(sourcePartLeads(built, november, null, "Other", "No source set").map((lead) => lead.email)).toEqual([
      "e@example.com",
    ]);
    expect(sourcePartLeads(built, november, null, "Other", "Reed").map((lead) => lead.email)).toEqual(["c@example.com"]);

    // Picking Other shows its leads, each still under its own source.
    expect(summarise(built, november, null, "Other").leads.map((lead) => lead.source).sort()).toEqual(["", "FB Lead", "Reed"]);
    expect(built.diagnostics.otherSources).toEqual([
      { name: "FB Lead", leads: 1 },
      { name: "Level 3 to 4", leads: 1 },
      { name: "No source set", leads: 1 },
      { name: "Reed", leads: 1 },
    ]);
  });

  it("gives the application form a row of its own, first, when the funnel is shown, and leaves earlier periods as they were", () => {
    const built = model(
      [
        infoRequest({ Email: "a@example.com", Lead_Source: "Info Request", Created_Time: "2026-12-02T10:00:00Z" }),
        infoRequest({ Email: "b@example.com", Lead_Source: "Info Request", Created_Time: "2026-12-03T10:00:00Z" }),
        infoRequest({ Email: "c@example.com", Lead_Source: "Reed", Created_Time: "2026-12-04T10:00:00Z" }),
        applicant({ Email: "a@example.com", Lead_Status: "Waiting On Applicant To Pay", Created_Time: "2026-12-05T10:00:00Z" }),
        // Two people who applied without enquiring first. Their records have no Lead Source.
        applicant({ Email: "x@example.com", Lead_Status: "Waiting On Applicant To Pay", Created_Time: "2026-12-06T10:00:00Z" }),
        applicant({ Email: "y@example.com", Lead_Status: "Totara Setting Up", Created_Time: "2026-12-07T10:00:00Z" }),
      ],
      HUB_CONFIG,
    );
    const december = { from: new Date(2026, 11, 1), to: null };
    expect(funnelShownSources(HUB_CONFIG)).toEqual(["Application Form", "Information Requests", "Level 3", "ELCAS"]);

    // The funnel: the application form is listed by name and goes first; the others are ranked; Other is last.
    const funnel = summarise(built, december, null, null, "application");
    const table = sourceTable(funnel.bySource, sourceOptions(built, december, null, true), {
      shown: funnelShownSources(HUB_CONFIG),
      other: "Other",
      first: "Application Form",
    });
    expect(table.map((row) => [row.key, row.leads, row.applications, row.conversions])).toEqual([
      ["Application Form", 2, 2, 1],
      ["Information Requests", 2, 1, 0],
      ["Level 3", 0, 0, 0],
      ["ELCAS", 0, 0, 0],
      ["Other", 1, 0, 0],
    ]);
    expect(summarise(built, december, null, "Application Form", "application")).toMatchObject({ total: 2, applications: 2, conversions: 1 });
    expect(sourceBreakdown(built, december, null, "Other", true).map((part) => part.key)).toEqual(["Reed"]);

    // Leads and conversions only, as for earlier periods: the application form still counts under Other.
    const classic = summarise(built, { from: null, to: null });
    expect(classic.bySource.map((row) => [row.key, row.leads, row.conversions])).toEqual([
      ["Other", 3, 1],
      ["Information Requests", 2, 0],
    ]);
    expect(sourceBreakdown(built, { from: null, to: null }, null, "Other").map((part) => [part.key, part.leads])).toEqual([
      ["Application Form", 2],
      ["Reed", 1],
    ]);
  });

  it("uses the real settings to list Information Requests, Level 3 and ELCAS, with the rest as Other", () => {
    expect(HUB_CONFIG.shownSources).toEqual(["Information Requests", "Level 3", "ELCAS"]);
    expect(HUB_CONFIG.otherSourcesName).toBe("Other");
    const built = model(records, HUB_CONFIG);
    expect(summarise(built, { from: null, to: null }).bySource.map((row) => [row.key, row.leads])).toEqual([
      ["ELCAS", 2],
      ["Other", 2],
    ]);
  });

  it("offers one person only the sources their own leads came from", () => {
    const built = model(records);
    const ann = built.people.find((person) => person.name === "Ann")!;
    expect(sourceOptions(built, { from: null, to: null }, ann.id).map((option) => option.key)).toEqual(["ELCAS"]);
  });

  it("counts a conversion against the lead it came from, so every figure for a period adds up", () => {
    // Two November enquiries, one of which has converted, a repeat of it, and one December enquiry still open.
    const built = buildModel({
      config: EVERY_SOURCE,
      fields: FIELDS,
      records: [
        infoRequest({ Email: "a@example.com", Lead_Source: "ELCAS", Owner: { id: "U1", name: "Ann" }, Created_Time: "2026-11-05T09:00:00Z" }),
        infoRequest({ Email: "a@example.com", Lead_Source: "ELCAS", Owner: { id: "U1", name: "Ann" }, Created_Time: "2026-11-09T09:00:00Z" }),
        infoRequest({ Email: "b@example.com", Lead_Source: "ELCAS", Owner: { id: "U1", name: "Ann" }, Created_Time: "2026-11-06T09:00:00Z" }),
        infoRequest({ Email: "c@example.com", Lead_Source: "Level 3", Owner: { id: "U2", name: "Bob" }, Created_Time: "2026-12-03T09:00:00Z" }),
        // The application was last edited in December. That does not move the conversion to December.
        applicant({
          Email: "a@example.com",
          Lead_Status: "Totara Setting Up",
          Created_Time: "2026-11-20T09:00:00Z",
          Modified_Time: "2026-12-14T10:00:00Z",
        }),
      ],
    });
    const november = { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-12-01T00:00:00Z") };
    const december = { from: new Date("2026-12-01T00:00:00Z"), to: new Date("2027-01-01T00:00:00Z") };

    // November's leads: three received, one of them converted, one a repeat, one still open.
    const summary = summarise(built, november);
    expect(summary).toMatchObject({ total: 3, conversions: 1, duplicates: 1, open: 1, rate: 1 / 3 });
    expect(summary.conversions + summary.duplicates + summary.open).toBe(summary.total);
    expect(summary.bySource).toMatchObject([{ key: "ELCAS", leads: 3, conversions: 1, rate: 1 / 3 }]);
    expect(summary.byOwner.map((row) => [row.key, row.leads, row.conversions])).toEqual([["Ann", 3, 1]]);

    // December's lead has not converted, so December shows no conversion and no row has more conversions than leads.
    const later = summarise(built, december);
    expect(later).toMatchObject({ total: 1, conversions: 0, open: 1, rate: 0 });
    expect(later.bySource).toMatchObject([{ key: "Level 3", leads: 1, conversions: 0, rate: 0 }]);
    expect(sourceTable(later.bySource, sourceOptions(built, december))).toMatchObject([
      { key: "Level 3", leads: 1, conversions: 0, rate: 0, latest: new Date("2026-12-03T09:00:00Z") },
      { key: "ELCAS", leads: 0, conversions: 0, rate: 0, latest: new Date("2026-11-09T09:00:00Z") },
    ]);

    // Picking a source shows the same figures as its row, and the rows add up to the headline.
    expect(summarise(built, november, null, "ELCAS")).toMatchObject({ total: 3, conversions: 1 });
    for (const period of [november, december, { from: null, to: null }]) {
      const all = summarise(built, period);
      expect(all.bySource.reduce((sum, row) => sum + row.conversions, 0)).toBe(all.conversions);
      expect(all.bySource.every((row) => row.conversions <= row.leads)).toBe(true);
    }
  });

  it("shows leads, then applications, then sales, and keeps a sale counted as an application", () => {
    const enquiries = [
      infoRequest({ Email: "a@example.com", Lead_Source: "ELCAS", Owner: { id: "U1", name: "Ann" }, Created_Time: "2026-11-12T09:00:00Z" }),
      // A repeat enquiry from the same person.
      infoRequest({ Email: "a@example.com", Lead_Source: "ELCAS", Owner: { id: "U1", name: "Ann" }, Created_Time: "2026-11-16T09:00:00Z" }),
      infoRequest({ Email: "b@example.com", Lead_Source: "ELCAS", Owner: { id: "U1", name: "Ann" }, Created_Time: "2026-11-13T09:00:00Z" }),
      infoRequest({ Email: "c@example.com", Lead_Source: "ELCAS", Owner: { id: "U1", name: "Ann" }, Created_Time: "2026-11-14T09:00:00Z" }),
      infoRequest({ Email: "d@example.com", Lead_Source: "Level 3", Owner: { id: "U2", name: "Bob" }, Created_Time: "2026-11-15T09:00:00Z" }),
      infoRequest({ Email: "e@example.com", Lead_Source: "Level 3", Owner: { id: "U2", name: "Bob" }, Created_Time: "2026-11-15T10:00:00Z" }),
    ];
    const applied = (email: string, state: string) =>
      applicant({ Email: email, Lead_Status: state, Created_Time: "2026-11-20T09:00:00Z" });
    const november = { from: new Date(2026, 10, 10), to: new Date(2026, 11, 1) };

    // Two ELCAS leads have applied, and one of the two is a sale. One Level 3 lead has applied.
    const before = summarise(
      model([...enquiries, applied("a@example.com", "Waiting On Applicant To Pay"), applied("b@example.com", "Totara Setting Up"), applied("d@example.com", "Invoice Needed")]),
      november,
      null,
      null,
      "application",
    );
    expect(before).toMatchObject({ total: 6, applications: 3, conversions: 1, duplicates: 1, open: 2 });
    expect(before.applications + before.duplicates + before.open).toBe(before.total);
    expect(before.applicationRate).toBe(3 / 6);
    expect(before.saleRate).toBe(1 / 3);
    // Ranked by lead to application rate: Level 3 has 1 of 2, ELCAS 2 of 4, so the application to sale rate decides.
    expect(before.bySource).toMatchObject([
      { key: "ELCAS", leads: 4, applications: 2, conversions: 1, applicationRate: 0.5, saleRate: 0.5, rate: 0.25 },
      { key: "Level 3", leads: 2, applications: 1, conversions: 0, applicationRate: 0.5, saleRate: 0, rate: 0 },
    ]);
    expect(before.byOwner).toMatchObject([
      { key: "Ann", leads: 4, applications: 2, conversions: 1 },
      { key: "Bob", leads: 2, applications: 1, conversions: 0 },
    ]);
    expect(before.leads.filter((lead) => lead.email === "a@example.com").map((lead) => lead.result).sort()).toEqual([
      "applied",
      "duplicate",
    ]);

    // The first application moves on to a sale: lead to application stays the same, application to sale goes up.
    const after = summarise(
      model([...enquiries, applied("a@example.com", "Preparing Enrolment Contract"), applied("b@example.com", "Totara Setting Up"), applied("d@example.com", "Invoice Needed")]),
      november,
      null,
      null,
      "application",
    );
    expect(after).toMatchObject({ total: 6, applications: 3, conversions: 2, duplicates: 1, open: 2 });
    expect(after.applicationRate).toBe(before.applicationRate);
    expect(after.saleRate).toBe(2 / 3);
    expect(after.bySource[0]).toMatchObject({ key: "ELCAS", applications: 2, conversions: 2, applicationRate: 0.5, saleRate: 1 });
  });

  it("shows the application step only for a period that starts once it is recorded", () => {
    expect(showsFunnel({ from: new Date(2026, 10, 10), to: null }, HUB_CONFIG)).toBe(true);
    expect(showsFunnel({ from: new Date(2026, 11, 1), to: new Date(2026, 11, 8) }, HUB_CONFIG)).toBe(true);
    expect(showsFunnel({ from: new Date(2026, 10, 9), to: null }, HUB_CONFIG)).toBe(false);
    expect(showsFunnel({ from: new Date(2026, 10, 1), to: new Date(2026, 11, 1) }, HUB_CONFIG)).toBe(false);
    expect(showsFunnel({ from: new Date(2026, 0, 1), to: null }, HUB_CONFIG)).toBe(false);
    // All time has no start, so it reaches back before the application step was recorded.
    expect(showsFunnel({ from: null, to: null }, HUB_CONFIG)).toBe(false);
    expect(showsFunnel({ from: null, to: null }, { funnelFrom: "" })).toBe(true);
    expect(funnelStart(HUB_CONFIG)).toEqual(new Date(2026, 10, 10));
  });

  it("counts a historic student as a conversion by email, phone or name, and uses their course", () => {
    const byEmail = infoRequest({
      id: "1",
      Email: "hist.email@example.com",
      Phone: "01632960001",
      Full_Name: "Hist Email",
      First_Name: "Hist",
      Last_Name: "Email",
      Course: "Enquiry Course",
    });
    const byPhone = infoRequest({
      id: "2",
      Email: "hist.phone@example.com",
      Phone: "07123456789",
      Full_Name: "Hist Phone",
      First_Name: "Hist",
      Last_Name: "Phone",
    });
    const byName = infoRequest({
      id: "3",
      Email: "hist.name@example.com",
      Phone: "01632960003",
      Full_Name: "Alex Specimen",
      First_Name: "Alex",
      Last_Name: "Specimen",
    });
    const historic = [
      {
        emailHash: hashEmail("hist.email@example.com"),
        phoneHash: "",
        nameHash: "",
        course: "RQF 24 HNC EEE",
        startDate: "2025-01-15",
      },
      { emailHash: "", phoneHash: hashPhone("+44 7123 456789"), nameHash: "", course: "L3 FDE", startDate: "2025-02-01" },
      { emailHash: "", phoneHash: "", nameHash: hashName("Alex Specimen"), course: "HTQ HNC ACE", startDate: "2025-03-01" },
    ];
    const built = buildModel({ config: HUB_CONFIG, fields: FIELDS, records: [byEmail, byPhone, byName], historic });
    expect(built.leads.map((lead) => `${lead.email}:${lead.result}:${lead.course}:${lead.applicant?.via}`).sort()).toEqual([
      "hist.email@example.com:converted:RQF 24 HNC EEE:historic",
      "hist.name@example.com:converted:HTQ HNC ACE:historic",
      "hist.phone@example.com:converted:L3 FDE:historic",
    ]);
    expect(built.leads.find((lead) => lead.email.startsWith("hist.email"))?.courseStart?.toISOString().startsWith("2025-01-15")).toBe(
      true,
    );
    expect(built.diagnostics.totals).toMatchObject({ historicStudents: 3, historicConversions: 3, historicUnmatched: 0, conversions: 3 });
  });

  it("lets the Admissions Blueprint win when the same person is also on the historic list", () => {
    const enquiry = infoRequest({ Email: "both@example.com", Course: "Enquiry Course" });
    const applicantRow = applicant({ Email: "both@example.com", Course: "Blueprint Course", Lead_Status: "Totara Setting Up" });
    const historic = [{ emailHash: hashEmail("both@example.com"), phoneHash: "", nameHash: "", course: "Spreadsheet Course" }];
    const built = buildModel({
      config: HUB_CONFIG,
      fields: FIELDS,
      records: [enquiry, applicantRow],
      historic,
    });
    expect(built.leads[0]).toMatchObject({
      result: "converted",
      course: "Blueprint Course",
      applicant: { via: "blueprint", state: "Totara Setting Up" },
    });
    expect(built.diagnostics.totals).toMatchObject({ conversions: 1, historicConversions: 0, historicUnmatched: 1 });
  });

  it("leaves blank, Not set and N/A out of lead sources and conversions by course", () => {
    const built = model([
      infoRequest({ Email: "a@example.com", Lead_Source: "ELCAS", Course: "HNC" }),
      infoRequest({ Email: "b@example.com", Lead_Source: "", Course: "" }),
      infoRequest({ Email: "c@example.com", Lead_Source: "Not set", Course: "N/A" }),
      infoRequest({ Email: "d@example.com", Lead_Source: "Google", Course: "HND" }),
      applicant({ Email: "a@example.com", Course: "HNC", Lead_Status: "Totara Setting Up" }),
      applicant({ Email: "b@example.com", Course: "", Lead_Status: "Totara Setting Up" }),
      applicant({ Email: "c@example.com", Course: "N/A", Lead_Status: "Totara Setting Up" }),
      applicant({ Email: "d@example.com", Course: "HND", Lead_Status: "Pending Applicant To Sign" }),
    ]);
    const summary = summarise(built, { from: null, to: null });
    expect(summary.total).toBe(4);
    expect(summary.conversions).toBe(4);
    expect(summary.bySource.map((group) => group.key)).toEqual(["ELCAS", "Google"]);
    expect(summary.byCourse).toEqual([
      { key: "HNC", conversions: 1 },
      { key: "HND", conversions: 1 },
    ]);
  });

  it("counts Info Request and Information Requests as one source, named Information Requests", () => {
    const built = model([
      infoRequest({ Email: "a@example.com", Lead_Source: "Information Requests" }),
      infoRequest({ Email: "b@example.com", Lead_Source: "Info Request" }),
      infoRequest({ Email: "c@example.com", Lead_Source: "info  request" }),
      infoRequest({ Email: "d@example.com", Lead_Source: "Chat" }),
      applicant({ Email: "b@example.com", Lead_Status: "Totara Setting Up" }),
    ]);
    expect(summarise(built, { from: null, to: null }).bySource).toMatchObject([
      { key: "Information Requests", leads: 3, conversions: 1, rate: 1 / 3 },
      { key: "Chat", leads: 1, conversions: 0, rate: 0 },
    ]);
    // The Setup check still lists each source as Zoho has it.
    expect(built.diagnostics.groups.map((group) => group.source).sort()).toContain("Info Request");
  });

  it("counts leads by Created Time, and conversions among the leads received in the period", () => {
    const november = { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-12-01T00:00:00Z") };
    const september = { from: new Date("2026-09-01T00:00:00Z"), to: new Date("2026-10-01T00:00:00Z") };
    // a enquired in November and d in September. Both have converted.
    const built = model(records, HUB_CONFIG);
    expect(summarise(built, november)).toMatchObject({ total: 3, conversions: 1, open: 2 });
    expect(summarise(built, november).byCourse).toEqual([{ key: "HNC", conversions: 1 }]);
    expect(summarise(built, september)).toMatchObject({ total: 1, conversions: 1, open: 0, rate: 1 });
    expect(summarise(built, september).byCourse).toEqual([{ key: "HND", conversions: 1 }]);
  });

  it("starts Day, Week, Month and Year at the beginning of the current period", () => {
    // Wednesday 2 December 2026, mid-afternoon.
    const now = new Date(2026, 11, 2, 15, 4);
    expect(rangeFor("day", now)).toEqual({ from: new Date(2026, 11, 2), to: null });
    expect(rangeFor("week", now)).toEqual({ from: new Date(2026, 10, 30), to: null });
    expect(rangeFor("month", now)).toEqual({ from: new Date(2026, 11, 1), to: null });
    expect(rangeFor("year", now)).toEqual({ from: new Date(2026, 0, 1), to: null });
    expect(rangeFor("all", now)).toEqual({ from: null, to: null });
  });

  it("treats a custom date range as inclusive on both ends", () => {
    const range = rangeFor("custom", new Date(2026, 11, 2), {
      from: new Date(2026, 10, 1),
      to: new Date(2026, 10, 30),
    });
    expect(range.from).toEqual(new Date(2026, 10, 1));
    expect(range.to).toEqual(new Date(2026, 11, 1));
    const swapped = rangeFor("custom", new Date(2026, 11, 2), {
      from: new Date(2026, 10, 30),
      to: new Date(2026, 10, 1),
    });
    expect(swapped).toEqual(range);
  });

  it("counts every lead under All time, including one with no date", () => {
    const now = new Date(2026, 11, 2, 15, 4);
    const undated = infoRequest({ Email: "undated@example.com", Created_Time: null });
    const old = infoRequest({ Email: "old@example.com", Created_Time: "2020-03-01T10:00:00Z" });
    const built = model([...records, undated, old]);
    expect(summarise(built, rangeFor("all", now)).total).toBe(model(records).leads.length + 2);
    expect(summarise(built, rangeFor("year", now)).leads.map((entry) => entry.email)).not.toContain("old@example.com");
    expect(summarise(built, rangeFor("year", now)).leads.map((entry) => entry.email)).not.toContain("undated@example.com");
  });

  it("treats Monday as the first day of the week, including on a Sunday", () => {
    expect(rangeFor("week", new Date(2026, 10, 30, 9, 0)).from).toEqual(new Date(2026, 10, 30));
    expect(rangeFor("week", new Date(2026, 11, 6, 23, 0)).from).toEqual(new Date(2026, 10, 30));
  });
});

function viewer(values: Partial<Viewer>): Viewer {
  return { id: "U1", name: "Test User", email: "test.user@example.com", roleName: "", profileName: "Standard", ...values };
}

describe("who sees what", () => {
  it("gives the Sales Director the company view and sales colleagues their own view", () => {
    expect(resolveAccess(viewer({ roleName: "Sales Director" }), HUB_CONFIG).level).toBe("company");
    expect(resolveAccess(viewer({ roleName: "Sales Colleague" }), HUB_CONFIG).level).toBe("own");
    expect(resolveAccess(viewer({ roleName: "Sales colleague" }), HUB_CONFIG).level).toBe("own");
  });

  it("gives a CRM administrator the company view so every view can be checked", () => {
    expect(resolveAccess(viewer({ roleName: "CEO", profileName: "Administrator" }), HUB_CONFIG).level).toBe("company");
  });

  it("falls back to the own view for unknown roles and when Zoho names no user", () => {
    expect(resolveAccess(viewer({ roleName: "Admissions Officer" }), HUB_CONFIG).level).toBe("own");
    expect(resolveAccess(viewer({ roleName: "" }), HUB_CONFIG).level).toBe("own");
    expect(resolveAccess(null, HUB_CONFIG).level).toBe("own");
    expect(resolveAccess(viewer({ id: "", roleName: "Sales Director" }), HUB_CONFIG).level).toBe("own");
  });

  it("can give the company view to a listed email, ignoring capitals", () => {
    const config = { ...HUB_CONFIG, access: { ...HUB_CONFIG.access, companyViewEmails: ["Someone@Example.com"] } };
    expect(resolveAccess(viewer({ email: "someone@example.com", roleName: "Sales Colleague" }), config).level).toBe("company");
  });

  it("gives everyone on the shared Sales role their own view unless their sign-in is listed", () => {
    const fingerprint = createHash("sha256").update("director@example.com").digest("hex");
    const config = { ...HUB_CONFIG, access: { ...HUB_CONFIG.access, companyViewEmailHashes: [fingerprint.toUpperCase()] } };
    const colleague = viewer({ email: "colleague@example.com", roleName: "Sales", profileName: "Sales Profile" });
    const director = viewer({ email: " Director@Example.com ", roleName: "Sales", profileName: "Admissions Profile" });
    const admissions = viewer({ email: "admissions@example.com", roleName: "Sales", profileName: "Admissions Profile" });
    expect(resolveAccess(colleague, config).level).toBe("own");
    expect(resolveAccess(director, config).level).toBe("company");
    expect(resolveAccess(admissions, config).level).toBe("own");
    expect(resolveAccess(viewer({ email: "" }), config).level).toBe("own");
  });

  it("lists sign-ins in the settings as fingerprints, never as addresses", () => {
    expect(HUB_CONFIG.access.companyViewEmails).toEqual([]);
    for (const entry of HUB_CONFIG.access.companyViewEmailHashes) expect(entry).toMatch(/^[0-9a-f]{64}$/);
  });

  it("works out the same fingerprint as the standard SHA-256", () => {
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    for (const length of [0, 1, 20, 55, 56, 57, 63, 64, 65, 119, 120, 200]) {
      const text = "é@x.org".repeat(40).slice(0, length);
      expect(sha256(text)).toBe(createHash("sha256").update(text).digest("hex"));
    }
  });

  it("reads the signed-in user from Zoho, and treats a user without an id as unknown", () => {
    expect(
      toViewer({ id: 123, full_name: "Jo Example", email: "jo@example.com", role: { name: "Sales Colleague" }, profile: { name: "Standard" } }),
    ).toEqual({ id: "123", name: "Jo Example", email: "jo@example.com", roleName: "Sales Colleague", profileName: "Standard" });
    expect(toViewer({ full_name: "No Id" })).toBeNull();
    expect(toViewer(undefined)).toBeNull();
  });

  const records = [
    infoRequest({ Email: "a@example.com", Owner: { name: "Ann", id: "U1" }, Created_Time: "2026-11-10T10:00:00Z" }),
    infoRequest({ Email: "b@example.com", Owner: { name: "Ann", id: "U1" }, Created_Time: "2026-11-11T10:00:00Z" }),
    infoRequest({ Email: "c@example.com", Owner: { name: "Bob", id: "U2" }, Created_Time: "2026-11-12T10:00:00Z" }),
    applicant({ Email: "a@example.com", Owner: { name: "Admissions", id: "U9" }, Lead_Status: "Totara Setting Up" }),
    applicant({ Email: "c@example.com", Owner: { name: "Admissions", id: "U9" }, Lead_Status: "Totara Setting Up" }),
  ];
  const everything = { from: null, to: null };

  it("counts only a person's own leads in their view", () => {
    const built = model(records);
    const ann = summarise(built, everything, "U1");
    expect(ann.leads.map((entry) => entry.email).sort()).toEqual(["a@example.com", "b@example.com"]);
    expect(ann).toMatchObject({ total: 2, conversions: 1, rate: 0.5 });
    expect(ann.byOwner.map((group) => group.key)).toEqual(["Ann"]);
    expect(summarise(built, everything, "U2")).toMatchObject({ total: 1, conversions: 1, rate: 1 });
  });

  it("shows nothing to someone who owns no leads", () => {
    expect(summarise(model(records), everything, "U404")).toMatchObject({ total: 0, conversions: 0, rate: 0 });
  });

  it("ranks the team with each person's id in the company view", () => {
    expect(summarise(model(records), everything).byOwner).toMatchObject([
      { id: "U2", key: "Bob", leads: 1, conversions: 1, rate: 1 },
      { id: "U1", key: "Ann", leads: 2, conversions: 1, rate: 0.5 },
    ]);
  });

  it("keeps two owners with the same name apart", () => {
    const built = model([
      infoRequest({ Email: "a@example.com", Owner: { name: "Sam", id: "U1" } }),
      infoRequest({ Email: "b@example.com", Owner: { name: "Sam", id: "U2" } }),
    ]);
    expect(summarise(built, everything).byOwner.map((group) => group.id).sort()).toEqual(["U1", "U2"]);
  });
});

describe("who a lead counts for", () => {
  const CALL_FIELD: ZohoField = { api_name: "Call_Taken_By", field_label: "Call taken by", data_type: "userlookup" };
  const everything = { from: null, to: null };
  const withCalls = (records: ZohoRecord[], callField: ZohoField = CALL_FIELD, signedIn?: { id: string; name: string }) =>
    buildModel({ config: HUB_CONFIG, fields: [...FIELDS, callField], records, viewer: signedIn });

  it("finds the field saying who takes the call, and ignores other call fields", () => {
    expect(
      detectCallTakerField([
        { api_name: "Call_Requested", field_label: "Would you like a call?", data_type: "boolean" },
        { api_name: "Call_Time", field_label: "Call time", data_type: "datetime" },
        { api_name: "Call_Outcome", field_label: "Call outcome", data_type: "picklist" },
        CALL_FIELD,
      ])?.api_name,
    ).toBe("Call_Taken_By");
    expect(detectCallTakerField(FIELDS)).toBeNull();
    expect(detectCallTakerField([{ api_name: "Recall", field_label: "Recall date", data_type: "userlookup" }])).toBeNull();
  });

  it("counts a lead for its owner and for the person selected to take the call", () => {
    const built = withCalls([
      infoRequest({ Email: "a@example.com", Owner: { name: "Ann", id: "U1" }, Call_Taken_By: { name: "Bob", id: "U2" } }),
      infoRequest({ Email: "b@example.com", Owner: { name: "Ann", id: "U1" }, Call_Taken_By: { name: "Ann", id: "U1" } }),
      infoRequest({ Email: "c@example.com", Owner: { name: "Ann", id: "U1" } }),
      applicant({ Email: "a@example.com", Lead_Status: "Totara Setting Up" }),
    ]);
    expect(summarise(built, everything, "U1")).toMatchObject({ total: 3, conversions: 1 });
    expect(summarise(built, everything, "U2")).toMatchObject({ total: 1, conversions: 1, rate: 1 });
    expect(summarise(built, everything)).toMatchObject({ total: 3, conversions: 1 });
    expect(summarise(built, everything).byOwner).toMatchObject([
      { id: "U2", key: "Bob", leads: 1, conversions: 1, rate: 1 },
      { id: "U1", key: "Ann", leads: 3, conversions: 1, rate: 1 / 3 },
    ]);
    expect(built.people).toEqual([
      { id: "U1", name: "Ann" },
      { id: "U2", name: "Bob" },
    ]);
    expect(built.leads.find((entry) => entry.email === "a@example.com")?.callTaker).toBe("Bob");
    expect(built.diagnostics.totals.salesLeadsWithCallTaker).toBe(2);
  });

  it("ties a call taker recorded by name to the right Zoho user, including the person signed in", () => {
    const picklist: ZohoField = { api_name: "Call_Taken_By", field_label: "Call taken by", data_type: "picklist" };
    const built = withCalls(
      [
        infoRequest({ Email: "a@example.com", Owner: { name: "Ann Example", id: "U1" }, Call_Taken_By: "Bob" }),
        infoRequest({ Email: "b@example.com", Owner: { name: "Ann Example", id: "U1" }, Call_Taken_By: "ann example" }),
        infoRequest({ Email: "c@example.com", Owner: { name: "Ann Example", id: "U1" }, Call_Taken_By: "Someone Else" }),
        infoRequest({ Email: "d@example.com", Owner: { name: "Ann Example", id: "U1" }, Call_Taken_By: "-None-" }),
      ],
      picklist,
      { id: "U2", name: "Bob Sample" },
    );
    expect(summarise(built, everything, "U2").leads.map((entry) => entry.email)).toEqual(["a@example.com"]);
    expect(summarise(built, everything, "U1").total).toBe(4);
    expect(built.diagnostics.callTakersUnmatched).toEqual(["Someone Else"]);
    expect(built.people.map((person) => person.name)).toEqual(["Ann Example", "Bob Sample", "Someone Else"]);
  });

  it("falls back to the lead owner alone when there is no call field", () => {
    const built = model([infoRequest({ Email: "a@example.com", Owner: { name: "Ann", id: "U1" }, Call_Taken_By: { name: "Bob", id: "U2" } })]);
    expect(built.diagnostics.callTakerField).toBeNull();
    expect(built.leads[0].creditIds).toEqual(["U1"]);
  });
});

describe("tasks", () => {
  // Wednesday 2 December 2026, mid-afternoon.
  const now = new Date(2026, 11, 2, 15, 4);
  const records: ZohoRecord[] = [
    { id: "1", Subject: "Call back", Due_Date: "2026-12-01", Status: "Not Started", Owner: { name: "Ann", id: "U1" }, What_Id: { name: "Jo Example", id: "9" } },
    { id: "2", Subject: "Send brochure", Due_Date: "2026-12-02", Status: "In Progress", Owner: { name: "Ann", id: "U1" } },
    { id: "3", Subject: "Follow up", Due_Date: "2026-12-05", Status: "Not Started", Owner: { name: "Bob", id: "U2" } },
    { id: "4", Subject: "No date", Status: "Deferred", Owner: { name: "Bob", id: "U2" } },
    { id: "5", Subject: "Done this month", Due_Date: "2026-11-28", Status: "Completed", Closed_Time: "2026-12-01T10:00:00", Owner: { name: "Ann", id: "U1" } },
    { id: "6", Subject: "Done last month", Due_Date: "2026-11-10", Status: "Completed", Closed_Time: "2026-11-10T10:00:00", Owner: { name: "Bob", id: "U2" } },
  ];
  const tasks = buildTasks(records, HUB_CONFIG, now);
  const december = rangeFor("month", now);

  it("marks each task overdue, due today, upcoming, undated or done as of now", () => {
    expect(tasks.map((task) => task.state)).toEqual(["overdue", "today", "upcoming", "undated", "done", "done"]);
    expect(tasks[0].relatedTo).toBe("Jo Example");
    expect(tasks[1].due).toEqual(new Date(2026, 11, 2));
  });

  it("counts open tasks as of now and completed tasks inside the period", () => {
    const summary = summariseTasks(tasks, december);
    expect(summary).toMatchObject({ open: 4, overdue: 1, today: 1, completed: 1 });
    expect(summary.openTasks.map((task) => task.subject)).toEqual(["Call back", "Send brochure", "Follow up", "No date"]);
    expect(summary.completedTasks.map((task) => task.subject)).toEqual(["Done this month"]);
    expect(summariseTasks(tasks, rangeFor("year", now)).completed).toBe(2);
  });

  it("lists the team with the most overdue first", () => {
    expect(summariseTasks(tasks, december).byOwner).toEqual([
      { id: "U1", key: "Ann", open: 2, overdue: 1, today: 1, completed: 1 },
      { id: "U2", key: "Bob", open: 2, overdue: 0, today: 0, completed: 0 },
    ]);
  });

  it("shows a person only the tasks they own", () => {
    const bob = summariseTasks(tasks, december, "U2");
    expect(bob).toMatchObject({ open: 2, overdue: 0, today: 0, completed: 0 });
    expect(bob.byOwner.map((group) => group.key)).toEqual(["Bob"]);
    expect(summariseTasks(tasks, december, "U404").openTasks).toEqual([]);
  });

  const leads = model([
    infoRequest({ Email: "a@example.com", Owner: { name: "Ann", id: "U1" } }),
    infoRequest({ Email: "b@example.com", Owner: { name: "Cat", id: "U3" } }),
  ]).people;

  it("treats sales lead owners as the sales team and leaves other teams' tasks out", () => {
    const team = salesTeam(leads, tasks, { id: "U3", name: "Cat" });
    expect(team.people).toEqual([
      { id: "U1", name: "Ann" },
      { id: "U3", name: "Cat" },
    ]);
    expect(team.tasks.map((task) => task.owner)).toEqual(["Ann", "Ann", "Ann"]);
    expect(team.leftOut).toEqual([{ name: "Bob", tasks: 3 }]);
  });

  it("keeps the signed-in person's own tasks even if they own no sales leads", () => {
    const team = salesTeam(leads, tasks, { id: "U2", name: "Bob" });
    expect(team.people.map((person) => person.name)).toEqual(["Ann", "Bob", "Cat"]);
    expect(team.tasks).toHaveLength(6);
    expect(team.leftOut).toEqual([]);
    expect(team.notFound).toEqual([]);
  });

  it("limits the team to the names listed in the settings, by first or full name", () => {
    const owners = [
      { id: "U1", name: "Demi Clarke" },
      { id: "U2", name: "Marketing Team" },
      { id: "U3", name: "Sarah Carter" },
      { id: "U4", name: "Sarah-Jane Other" },
      { id: "U5", name: "Demitri Else" },
    ];
    const team = salesTeam(owners, [], { id: "U9", name: "Nikitha Admin" }, ["demi", "Jonah", " Sarah Carter ", ""]);
    expect(team.people).toEqual([
      { id: "U1", name: "Demi Clarke" },
      { id: "U3", name: "Sarah Carter" },
    ]);
    expect(team.notFound).toEqual(["Jonah"]);
  });

  it("finds a listed team member who owns tasks but no leads, and leaves an unlisted viewer out", () => {
    const team = salesTeam(leads, tasks, { id: "U3", name: "Cat" }, ["Bob"]);
    expect(team.people).toEqual([{ id: "U2", name: "Bob" }]);
    expect(team.tasks.map((task) => task.owner)).toEqual(["Bob", "Bob", "Bob"]);
    expect(team.leftOut).toEqual([{ name: "Ann", tasks: 3 }]);

    const signedIn = salesTeam([], [], { id: "U7", name: "Jonah Smith" }, ["Jonah"]);
    expect(signedIn.people).toEqual([{ id: "U7", name: "Jonah Smith" }]);
  });
});

describe("sample data and setup check", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const sample = buildSampleData(now);
  const data: HubData = {
    preview: true,
    ...sample,
    availabilityTruncated: false,
    availabilityError: null,
    viewNames: sample.views.map((view) => String(view.name)),
    viewsError: null,
    viewer: null,
    truncated: false,
    loadError: null,
    tasksTruncated: false,
    tasksError: null,
    loadedAt: now,
  };
  const built = buildModel({
    config: HUB_CONFIG,
    fields: sample.fields,
    records: sample.records,
    views: sample.views,
  });
  const [director, adviser] = sample.previewViewers;

  it("runs the sample data through the same rules without problems beyond the preview warning", () => {
    expect(built.leads.length).toBeGreaterThan(200);
    expect(built.diagnostics.totals.conversions).toBeGreaterThan(0);
    expect(built.diagnostics.totals.unmatchedApplicants).toBe(7);
    const levels = buildChecks(data, built, HUB_CONFIG, director).map((check) => check.level);
    expect(levels).not.toContain("problem");
    expect(levels.filter((level) => level === "warn")).toHaveLength(1);
  });

  it("raises problems when the layouts or state field can't be found", () => {
    // Neither the layout name nor the lead source is one the hub recognises.
    const renamed = sample.records.map((record) => ({ ...record, Layout: { id: "X", name: "Standard" }, Lead_Source: "Web" }));
    const broken = buildModel({ config: HUB_CONFIG, fields: [], records: renamed });
    const titles = buildChecks({ ...data, preview: false, fields: [], records: renamed }, broken, HUB_CONFIG, director)
      .filter((check) => check.level === "problem")
      .map((check) => check.title);
    expect(titles).toEqual(["No sales layout found", "No admissions layout found", "The field list could not be read"]);
  });

  it("previews the director on the company view and the colleagues on their own view", () => {
    expect(sample.previewViewers.map((entry) => `${entry.name}: ${resolveAccess(entry, HUB_CONFIG).level}`)).toEqual([
      "Sarah: company",
      "Demi: own",
      "Jonah: own",
    ]);
  });

  it("gives every lead to its owner and call taker, and counts it once for the company", () => {
    const everything = { from: null, to: null };
    const company = summarise(built, everything);
    const perPerson = sample.previewViewers.map((entry) => ({ id: entry.id, summary: summarise(built, everything, entry.id) }));

    for (const { id, summary } of perPerson) {
      expect(summary.total).toBeGreaterThan(0);
      expect(summary.leads.every((entry) => entry.creditIds.includes(id))).toBe(true);
    }
    // Leads owned outside the sales team count for the company and for none of the three.
    const elsewhere = company.leads.filter(
      (entry) => !sample.previewViewers.some((person) => entry.creditIds.includes(person.id)),
    );
    expect(elsewhere.some((entry) => entry.owner === "Marketing Team")).toBe(true);
    expect(elsewhere.some((entry) => entry.owner === "Admissions Team")).toBe(true);
    const seen = new Set(perPerson.flatMap(({ summary }) => summary.leads.map((entry) => entry.id)));
    expect(seen.size).toBe(company.total - elsewhere.length);
    // Some calls are taken by someone other than the owner, so those leads count for two people.
    expect(perPerson.reduce((sum, { summary }) => sum + summary.total, 0)).toBeGreaterThan(seen.size);
    expect(company.byOwner.map((group) => group.key).sort()).toEqual([
      "Admissions Team",
      "Demi",
      "Jonah",
      "Marketing Team",
      "Sarah",
    ]);

    // The company view lists only the sales team, and only their tasks.
    const team = salesTeam(built.people, buildTasks(sample.tasks, HUB_CONFIG, now), director, HUB_CONFIG.team);
    expect(team.people.map((person) => person.name)).toEqual(["Demi", "Jonah", "Sarah"]);
    expect(team.tasks).toHaveLength(70);
    expect(team.leftOut).toEqual([{ name: "Admissions Team", tasks: 5 }]);
    expect(team.notFound).toEqual([]);
    const teamCheck = buildChecks(data, built, HUB_CONFIG, director, team).find((check) => check.title.startsWith("Sales team"));
    expect(teamCheck).toMatchObject({ level: "ok", title: "Sales team: Demi, Jonah, Sarah" });

    const tasks = buildTasks(sample.tasks, HUB_CONFIG, now);
    const own = summariseTasks(tasks, everything, adviser.id);
    expect(own.open).toBeGreaterThan(0);
    expect(own.open).toBeLessThan(summariseTasks(tasks, everything).open);
    expect(own.openTasks.every((task) => task.ownerId === adviser.id)).toBe(true);
  });

  it("reports it when Zoho names no user or tasks can't be read", () => {
    const checks = buildChecks(
      { ...data, preview: false, tasks: [], tasksError: "NO_PERMISSION" },
      built,
      HUB_CONFIG,
      null,
    );
    expect(checks.find((check) => check.title === "Zoho did not say who is signed in")?.level).toBe("problem");
    expect(checks.find((check) => check.title === "Tasks could not be loaded")?.level).toBe("warn");
  });
});
