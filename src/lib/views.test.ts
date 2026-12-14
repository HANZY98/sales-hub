import { describe, expect, it } from "vitest";
import { HUB_CONFIG } from "../config/hub";
import { buildChecks } from "./checks";
import { buildModel, summarise } from "./logic";
import type { HubData, ZohoCriteria, ZohoCustomView, ZohoRecord } from "./types";
import { describeCriteria, matchesCriteria, resolveSourceViews, sourceViewOf, unsupportedIn } from "./views";
import { customViewsIn, loadSourceViews } from "./zoho";

const FIELD = "Optional_Supporting_Statment";

/** The answers as the enquiry form writes them at the top of the supporting statement. */
const answers = (served: "Yes" | "No", prior: "Yes" | "No") =>
  `Have you served/have you served in the armed forces?: ${served}\n\nDo you have relevant prior experience/qualifications?: ${prior}`;

/** A filter with two conditions joined by OR, shaped as Zoho returns one. */
const ELCAS_RULE: ZohoCriteria = {
  group_operator: "or",
  group: [
    { comparator: "contains", field: { api_name: FIELD }, value: answers("Yes", "Yes") },
    { comparator: "contains", field: { api_name: FIELD }, value: answers("Yes", "No") },
  ],
};
const ELCAS_VIEW: ZohoCustomView = { id: "77", name: "ELCAS", display_value: "ELCAS", criteria: ELCAS_RULE };

let nextId = 1;
const enquiry = (values: Record<string, unknown>): ZohoRecord => ({
  id: `v${nextId++}`,
  Layout: { id: "L1", name: "Sales-Admissions" },
  Lead_Source: "Information Requests",
  ...values,
});

describe("applying a saved Zoho filter's rule to a lead", () => {
  it("matches a lead whose text contains either value of an OR rule", () => {
    const text = (served: "Yes" | "No", prior: "Yes" | "No") => ({ id: "1", [FIELD]: `${answers(served, prior)}\n\nI am leaving the service next year.` });
    expect(matchesCriteria(text("Yes", "Yes"), ELCAS_RULE)).toBe(true);
    expect(matchesCriteria(text("Yes", "No"), ELCAS_RULE)).toBe(true);
    expect(matchesCriteria(text("No", "Yes"), ELCAS_RULE)).toBe(false);
    expect(matchesCriteria(text("No", "No"), ELCAS_RULE)).toBe(false);
    expect(matchesCriteria({ id: "2", [FIELD]: null }, ELCAS_RULE)).toBe(false);
    expect(matchesCriteria({ id: "3" }, ELCAS_RULE)).toBe(false);
  });

  it("ignores capitals and the kind of line break, as Zoho's own filter does", () => {
    const windows = { id: "1", [FIELD]: answers("Yes", "Yes").replace(/\n/g, "\r\n").toUpperCase() };
    expect(matchesCriteria(windows, ELCAS_RULE)).toBe(true);
  });

  it("applies AND groups, nested groups and the other text comparisons", () => {
    const record = { id: "1", Lead_Source: "Information Requests", City: "Leeds", Owner: { name: "Demi Clarke", id: "9" }, Notes: "" };
    const one = (comparator: string, field: string, value: unknown): ZohoCriteria => ({ comparator, field: { api_name: field }, value });
    expect(matchesCriteria(record, one("equal", "City", "leeds"))).toBe(true);
    expect(matchesCriteria(record, one("not_equal", "City", "York"))).toBe(true);
    expect(matchesCriteria(record, one("starts_with", "Lead_Source", "Information"))).toBe(true);
    expect(matchesCriteria(record, one("ends_with", "Lead_Source", "Forms"))).toBe(false);
    expect(matchesCriteria(record, one("not_contains", "Lead_Source", "ELCAS"))).toBe(true);
    expect(matchesCriteria(record, one("in", "City", ["York", "Leeds"]))).toBe(true);
    expect(matchesCriteria(record, one("not_in", "City", ["York", "Leeds"]))).toBe(false);
    // A lookup such as the owner is compared by name.
    expect(matchesCriteria(record, one("equal", "Owner", "Demi Clarke"))).toBe(true);
    expect(matchesCriteria(record, one("equal", "Notes", "${EMPTY}"))).toBe(true);
    expect(matchesCriteria(record, one("equal", "City", "${NOTEMPTY}"))).toBe(true);
    // Zoho gives a field as plain text in some replies.
    expect(matchesCriteria(record, { comparator: "equal", field: "City", value: "Leeds" })).toBe(true);

    const nested: ZohoCriteria = {
      group_operator: "and",
      group: [one("equal", "City", "Leeds"), { group_operator: "or", group: [one("equal", "Lead_Source", "ELCAS"), one("contains", "Lead_Source", "request")] }],
    };
    expect(matchesCriteria(record, nested)).toBe(true);
    expect(matchesCriteria({ ...record, City: "York" }, nested)).toBe(false);
  });

  it("refuses a rule it can't work out, rather than guessing", () => {
    const dated: ZohoCriteria = {
      group_operator: "and",
      group: [
        { comparator: "contains", field: { api_name: FIELD }, value: "armed forces?: Yes" },
        { comparator: "greater_than", field: { api_name: "Created_Time" }, value: "2026-12-01" },
        { comparator: "equal", field: { api_name: "Owner" }, value: "${CURRENTUSER}" },
      ],
    };
    expect(unsupportedIn(dated)).toEqual(["greater_than", "${CURRENTUSER}"]);
    expect(unsupportedIn(ELCAS_RULE)).toEqual([]);
    expect(resolveSourceViews([{ name: "ELCAS", criteria: dated }], ["ELCAS"])).toEqual({
      views: [],
      statuses: [expect.objectContaining({ name: "ELCAS", status: "unsupported", unsupported: ["greater_than", "${CURRENTUSER}"] })],
    });
  });

  it("puts the rule into words for the Setup check", () => {
    expect(describeCriteria(ELCAS_RULE)).toBe(
      `${FIELD} contains "Have you served/have you served in the armed forces?: Yes / Do you have relevant prior experience/qualifications?: Yes" OR ` +
        `${FIELD} contains "Have you served/have you served in the armed forces?: Yes / Do you have relevant prior experience/qualifications?: No"`,
    );
  });

  it("finds the filters named in the settings, and says which are missing or have no rule", () => {
    const resolved = resolveSourceViews(
      [{ name: "All Leads", system_defined: true }, { id: "5", display_value: "elcas ", criteria: ELCAS_RULE }, { name: "Reed", criteria: null }],
      ["ELCAS", "Reed", "Level 3"],
    );
    expect(resolved.views).toEqual([{ name: "elcas", criteria: ELCAS_RULE }]);
    expect(resolved.statuses.map((status) => [status.name, status.status])).toEqual([
      ["elcas", "applied"],
      ["Reed", "noRule"],
      ["Level 3", "missing"],
    ]);
    expect(sourceViewOf({ id: "1", [FIELD]: answers("Yes", "No") }, resolved.views)).toBe("elcas");
    expect(sourceViewOf({ id: "1", [FIELD]: answers("No", "No") }, resolved.views)).toBeNull();
  });
});

describe("lead sources picked out by a saved Zoho filter", () => {
  const records = [
    enquiry({ Email: "a@example.com", [FIELD]: answers("Yes", "Yes"), Created_Time: "2026-12-02T10:00:00Z" }),
    enquiry({ Email: "b@example.com", [FIELD]: answers("Yes", "No"), Created_Time: "2026-12-03T10:00:00Z" }),
    enquiry({ Email: "c@example.com", [FIELD]: answers("No", "Yes"), Created_Time: "2026-12-04T10:00:00Z" }),
    enquiry({ Email: "d@example.com", [FIELD]: null, Created_Time: "2026-12-05T10:00:00Z" }),
    // An older lead whose Lead Source field already says ELCAS joins the same row.
    enquiry({ Email: "e@example.com", Lead_Source: "ELCAS", Created_Time: "2025-05-05T10:00:00Z" }),
    { id: "app", Layout: { id: "L3", name: "Admissions NEW" }, Email: "a@example.com", Application_Status: "Totara Setting Up", Modified_Time: "2026-12-10T10:00:00Z" },
  ];
  const fields = [
    { api_name: "Lead_Source", field_label: "Lead Source", data_type: "picklist" },
    {
      api_name: "Application_Status",
      field_label: "Application Status",
      data_type: "picklist",
      pick_list_values: HUB_CONFIG.convertedStates.map((value) => ({ display_value: value, actual_value: value })),
    },
  ];
  const all = { from: null, to: null };

  it("reports a lead that meets the filter under the filter's name, not its Lead Source field", () => {
    const built = buildModel({ config: HUB_CONFIG, fields, records, views: [ELCAS_VIEW] });
    expect(summarise(built, all).bySource).toEqual([
      { key: "ELCAS", leads: 3, conversions: 1, rate: 1 / 3 },
      { key: "Information Requests", leads: 2, conversions: 0, rate: 0 },
    ]);
    // The filter picked out two; the third ELCAS lead is the older one, by its Lead Source field.
    expect(built.diagnostics.sourceViews).toEqual([expect.objectContaining({ name: "ELCAS", status: "applied", leads: 2 })]);
    expect(summarise(built, all, null, "ELCAS").leads.map((lead) => lead.email).sort()).toEqual([
      "a@example.com",
      "b@example.com",
      "e@example.com",
    ]);
  });

  it("follows the rule as it is in Zoho, so a changed filter changes the count", () => {
    const notServed: ZohoCustomView = {
      name: "ELCAS",
      criteria: {
        group_operator: "or",
        group: [
          { comparator: "contains", field: { api_name: FIELD }, value: answers("No", "Yes") },
          { comparator: "contains", field: { api_name: FIELD }, value: answers("No", "No") },
        ],
      },
    };
    const built = buildModel({ config: HUB_CONFIG, fields, records, views: [notServed] });
    expect(summarise(built, all, null, "ELCAS").leads.map((lead) => lead.email).sort()).toEqual(["c@example.com", "e@example.com"]);
  });

  it("leaves the Lead Source field in charge when the filter can't be read, and says so", () => {
    const built = buildModel({ config: HUB_CONFIG, fields, records, views: [] });
    // Ranked by conversion rate: the one conversion now sits under Information Requests.
    expect(summarise(built, all).bySource.map((row) => [row.key, row.leads])).toEqual([
      ["Information Requests", 4],
      ["ELCAS", 1],
    ]);
    expect(built.diagnostics.sourceViews).toEqual([{ name: "ELCAS", status: "missing", rule: "", unsupported: [], leads: 0 }]);

    const data = { preview: false, fields, records, tasks: [], availability: [], viewNames: ["All Leads", "My Leads"], viewsError: null, conversionDateMeta: {} } as unknown as HubData;
    const check = buildChecks(data, built, HUB_CONFIG, null).find((item) => item.title.includes("Zoho filter"));
    expect(check).toMatchObject({ level: "warn", title: 'The Zoho filter "ELCAS" was not found' });
    expect(check?.detail).toContain('"All Leads", "My Leads"');
  });
});

describe("reading saved filters from Zoho", () => {
  it("reads the list, then asks for each listed filter on its own to get its rule", async () => {
    const asked: { Entity: string; Id?: string }[] = [];
    const loaded = await loadSourceViews(
      async (request) => {
        asked.push(request);
        return request.Id
          ? { custom_views: [{ id: "77", name: "ELCAS", display_value: "ELCAS", criteria: ELCAS_RULE }] }
          : { custom_views: [{ id: "1", display_value: "All Leads" }, { id: "77", display_value: "ELCAS" }], info: {} };
      },
      "Leads",
      ["ELCAS"],
    );
    expect(asked).toEqual([{ Entity: "Leads" }, { Entity: "Leads", Id: "77" }]);
    expect(loaded.viewNames).toEqual(["All Leads", "ELCAS"]);
    expect(loaded.viewsError).toBeNull();
    expect(loaded.views).toEqual([{ id: "77", name: "ELCAS", display_value: "ELCAS", criteria: ELCAS_RULE }]);
  });

  it("reports a failure or no answer instead of holding up the leads", async () => {
    const failed = await loadSourceViews(async () => Promise.reject(new Error("No permission")), "Leads", ["ELCAS"]);
    expect(failed).toEqual({ views: [], viewNames: [], viewsError: "No permission" });

    const silent = await loadSourceViews(() => new Promise(() => {}), "Leads", ["ELCAS"], 20);
    expect(silent).toEqual({ views: [], viewNames: [], viewsError: "Zoho did not answer within 0.02 seconds" });

    const none = await loadSourceViews(async () => ({ custom_views: [] }), "Leads", []);
    expect(none).toEqual({ views: [], viewNames: [], viewsError: null });
  });

  it("reads a reply however Zoho wraps it", () => {
    expect(customViewsIn({ custom_views: [{ name: "A" }] })).toEqual([{ name: "A" }]);
    expect(customViewsIn(JSON.stringify({ custom_views: [{ name: "A" }] }))).toEqual([{ name: "A" }]);
    expect(customViewsIn({ custom_views: { name: "A" } })).toEqual([{ name: "A" }]);
    expect(customViewsIn([{ name: "A" }])).toEqual([{ name: "A" }]);
    expect(customViewsIn(null)).toEqual([]);
    expect(customViewsIn("not json")).toEqual([]);
  });
});
