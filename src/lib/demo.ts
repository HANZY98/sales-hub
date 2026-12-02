/**
 * Made-up sample data, used only when the hub is opened outside Zoho so the
 * layout can be previewed. Every name, email and number here is invented.
 * The shapes match what Zoho returns, so the same code runs in both cases.
 */
import type { ZohoField, ZohoLayout, ZohoRecord } from "./types";

const STATES = [
  "Applied - Started Check",
  "Verifying Residency",
  "Verify Documents",
  "Pass Criminality",
  "Verify English Proficiency",
  "Verifying Background Education",
  "Verifying Work Experience",
  "Verifying Course Motivation",
  "Verifying Course Selection",
  "Change Course",
  "Post Assessment",
  "Verifying Applicant Declaration",
  "Check RPL is needed",
  "Invoicing RPL",
  "Education RPL Review",
  "Invoice Needed",
  "Waiting On Applicant To Pay",
  "Preparing Enrolment Contract",
  "Pending Applicant To Sign",
  "Totara Setting Up",
  "Enrolled Finished Admissions Process",
  "Applicant Rejected",
  "Applicant Restarted",
];
const CONVERTED = STATES.slice(18, 21);
const EARLIER = STATES.slice(0, 18);

const SOURCES = [
  { name: "Google Level 3", weight: 34, convert: 0.16 },
  { name: "Website", weight: 22, convert: 0.12 },
  { name: "ELCAS", weight: 18, convert: 0.27 },
  { name: "Facebook", weight: 14, convert: 0.05 },
  { name: "Referral", weight: 8, convert: 0.33 },
  { name: "Open Day", weight: 4, convert: 0.25 },
];
const COURSES = [
  "HNC Electrical & Electronic Engineering",
  "HND Electrical & Electronic Engineering",
  "Top Up HND Electronic & Electrical Systems",
  "HNC Mechanical Engineering",
  "HNC General Engineering",
];
const OWNERS = ["Adviser One", "Adviser Two", "Adviser Three"];
const FIRST = ["Alex", "Sam", "Jordan", "Taylor", "Morgan", "Casey", "Riley", "Jamie", "Avery", "Robin", "Drew", "Quinn"];
const LAST = ["Sample", "Example", "Tester", "Placeholder", "Demo", "Mockley", "Fakenham", "Specimen"];

/** Small repeatable random number generator, so the preview looks the same on every load. */
function seeded(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function field(apiName: string, label: string, type: string, values?: string[]): ZohoField {
  return {
    api_name: apiName,
    field_label: label,
    data_type: type,
    ...(values ? { pick_list_values: values.map((value) => ({ display_value: value, actual_value: value })) } : {}),
  };
}

export function buildSampleData(now: Date): { fields: ZohoField[]; layouts: ZohoLayout[]; records: ZohoRecord[] } {
  const random = seeded(20261202);
  const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)];
  const pickSource = () => {
    let roll = random() * 100;
    for (const source of SOURCES) {
      roll -= source.weight;
      if (roll < 0) return source;
    }
    return SOURCES[0];
  };
  const daysAgo = (days: number) =>
    new Date(now.getTime() - days * 86_400_000 - Math.floor(random() * 30_000_000)).toISOString();

  const fields: ZohoField[] = [
    field("First_Name", "First Name", "text"),
    field("Last_Name", "Last Name", "text"),
    field("Email", "Email", "email"),
    field("Phone", "Phone", "phone"),
    field("Lead_Source", "Lead Source", "picklist", SOURCES.map((source) => source.name)),
    field("Course", "Course", "picklist", COURSES),
    field("Call_Requested", "Would you like a call?", "boolean"),
    field("Enquiry", "Your question", "textarea"),
    field("Lead_Status", "Lead Status", "picklist", STATES),
    field("Owner", "Lead Owner", "ownerlookup"),
    field("Created_Time", "Created Time", "datetime"),
  ];
  const layoutFields = (apiNames: string[]) =>
    apiNames.map((apiName) => fields.find((candidate) => candidate.api_name === apiName)!);
  const contact = { display_label: "Contact details", fields: layoutFields(["First_Name", "Last_Name", "Email", "Phone"]) };

  const infoRequest: ZohoLayout = {
    id: "L1",
    name: "Info Request",
    sections: [
      contact,
      { display_label: "Enquiry", fields: layoutFields(["Course", "Call_Requested", "Enquiry"]) },
      { display_label: "Lead information", fields: layoutFields(["Lead_Source", "Owner", "Created_Time"]) },
    ],
  };
  const sales: ZohoLayout = {
    id: "L2",
    name: "Sales",
    sections: [contact, { display_label: "Lead information", fields: layoutFields(["Lead_Source", "Course", "Owner", "Created_Time"]) }],
  };
  const admissions: ZohoLayout = {
    id: "L3",
    name: "Admissions",
    sections: [contact, { display_label: "Application", fields: layoutFields(["Course", "Lead_Status", "Owner"]) }],
  };

  const records: ZohoRecord[] = [];
  let nextId = 1;
  const add = (layout: ZohoLayout, values: Record<string, unknown>): ZohoRecord => {
    const record: ZohoRecord = {
      id: `90000000000${1_000_000 + nextId++}`,
      Layout: { id: layout.id, name: layout.name },
      ...values,
      Full_Name: `${String(values.First_Name)} ${String(values.Last_Name)}`,
    };
    records.push(record);
    return record;
  };
  const addApplicant = (lead: ZohoRecord, state: string, daysBack: number) => {
    const email = String(lead.Email);
    add(admissions, {
      First_Name: lead.First_Name,
      Last_Name: lead.Last_Name,
      Email: random() < 0.3 ? email.toUpperCase() : email,
      Phone: lead.Phone,
      Lead_Source: lead.Lead_Source,
      Course: random() < 0.85 ? lead.Course : pick(COURSES),
      Lead_Status: state,
      Owner: { name: "Admissions Team", id: "U9" },
      Created_Time: daysAgo(daysBack),
      Modified_Time: daysAgo(Math.max(0, daysBack - 3)),
    });
  };

  for (let i = 0; i < 260; i++) {
    const source = pickSource();
    const days = Math.floor(random() * 120);
    const owner = pick(OWNERS);
    const lead = add(random() < 0.8 ? infoRequest : sales, {
      First_Name: pick(FIRST),
      Last_Name: pick(LAST),
      Email: `sample.lead${i + 1}@example.com`,
      Phone: `01632 96${String(1000 + i).slice(-4)}`,
      Lead_Source: source.name,
      Course: pick(COURSES),
      Call_Requested: random() < 0.45,
      Enquiry: "Sample enquiry text for layout preview.",
      Lead_Status: null,
      Owner: { name: owner, id: `U${OWNERS.indexOf(owner)}` },
      Created_Time: daysAgo(days),
      Modified_Time: daysAgo(Math.max(0, days - 1)),
    });

    // Older leads have had longer to convert.
    const chance = source.convert * (days > 14 ? 1 : 0.35);
    const roll = random();
    if (roll < chance) addApplicant(lead, pick(CONVERTED), Math.max(0, days - 6));
    else if (roll < chance + 0.12) addApplicant(lead, pick(EARLIER), Math.max(0, days - 4));
    else if (roll < chance + 0.15) addApplicant(lead, "Applicant Rejected", Math.max(0, days - 4));

    // A few people send a second enquiry later.
    if (random() < 0.04 && days > 5) {
      add(infoRequest, {
        First_Name: lead.First_Name,
        Last_Name: lead.Last_Name,
        Email: lead.Email,
        Phone: lead.Phone,
        Lead_Source: lead.Lead_Source,
        Course: lead.Course,
        Call_Requested: true,
        Enquiry: "Second sample enquiry from the same person.",
        Lead_Status: null,
        Owner: lead.Owner,
        Created_Time: daysAgo(days - 5),
        Modified_Time: daysAgo(days - 5),
      });
    }
  }

  // People who applied without sending an enquiry first.
  for (let j = 0; j < 7; j++) {
    add(admissions, {
      First_Name: pick(FIRST),
      Last_Name: pick(LAST),
      Email: `direct.applicant${j + 1}@example.com`,
      Phone: "01632 960000",
      Lead_Source: "Website",
      Course: pick(COURSES),
      Lead_Status: pick(CONVERTED),
      Owner: { name: "Admissions Team", id: "U9" },
      Created_Time: daysAgo(20 + j),
      Modified_Time: daysAgo(10 + j),
    });
  }

  return { fields, layouts: [infoRequest, sales, admissions], records };
}
