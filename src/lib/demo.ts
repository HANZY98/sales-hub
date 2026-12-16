/**
 * Made-up sample data, used only when the hub is opened outside Zoho so the
 * layout can be previewed. Every lead, task, email and number here is
 * invented. The team's first names are real so the preview reads like the real
 * thing; the figures beside them are not theirs.
 * The shapes match what Zoho returns, so the same code runs in both cases.
 */
import { hashEmail, hashName, hashPhone, type HistoricStudent } from "./historic";
import type { Viewer, ZohoCustomView, ZohoField, ZohoLayout, ZohoRecord } from "./types";

/** The answers the enquiry form writes at the top of the supporting statement. */
const statement = (served: boolean) =>
  `Have you served/have you served in the armed forces?: ${served ? "Yes" : "No"}\n\nDo you have relevant prior experience/qualifications?: Yes\n\nSample supporting statement.`;

/** A made-up saved filter, shaped as Zoho returns one, that picks out the enquiries from people who have served. */
const SAMPLE_VIEWS: ZohoCustomView[] = [
  {
    id: "V1",
    name: "ELCAS",
    display_value: "ELCAS",
    system_defined: false,
    criteria: {
      comparator: "contains",
      field: { api_name: "Optional_Supporting_Statment" },
      value: "Have you served/have you served in the armed forces?: Yes",
    },
  },
];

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
  "Enrole/Finished Admissions Process",
  "Applicant Rejected",
  "Applicant Restarted",
];
const CONVERTED = STATES.slice(18, 21);
const EARLIER = STATES.slice(0, 18);

// Named as the CRM's own lead sources are.
const SOURCES = [
  { name: "Information Requests", weight: 34, convert: 0.16 },
  { name: "Level 3", weight: 22, convert: 0.12 },
  { name: "ELCAS", weight: 18, convert: 0.27 },
  { name: "FB Lead", weight: 14, convert: 0.05 },
  { name: "Reed", weight: 8, convert: 0.33 },
  { name: "Call-in", weight: 4, convert: 0.25 },
];
const COURSES = [
  "HNC Electrical & Electronic Engineering",
  "HND Electrical & Electronic Engineering",
  "Top Up HND Electronic & Electrical Systems",
  "HNC Mechanical Engineering",
  "HNC General Engineering",
];
/** The sales team. Each takes calls and owns leads; Sarah is also the Sales Director. */
const OWNERS = ["Demi", "Jonah", "Sarah"];
const DIRECTOR = "Sarah";
const TASK_SUBJECTS = [
  "Call back about course fees",
  "Send course brochure",
  "Follow up on enquiry",
  "Check employer funding answer",
  "Confirm preferred start date",
  "Second call attempt",
];
const OPEN_STATUSES = ["Not Started", "Not Started", "In Progress", "Waiting on someone else"];
const PRIORITIES = ["High", "Normal", "Normal", "Low"];

const user = (name: string) => ({ name, id: `U${OWNERS.indexOf(name)}` });

/** One sign-in per person, director first, so each view can be tried in the preview. */
const PREVIEW_VIEWERS: Viewer[] = [DIRECTOR, ...OWNERS.filter((name) => name !== DIRECTOR)].map((name) => ({
  ...user(name),
  email: `${name.toLowerCase()}@example.com`,
  roleName: name === DIRECTOR ? "Sales Director" : "Sales Colleague",
  profileName: "Standard",
}));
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

export function buildSampleData(now: Date): {
  fields: ZohoField[];
  layouts: ZohoLayout[];
  records: ZohoRecord[];
  tasks: ZohoRecord[];
  availability: ZohoRecord[];
  views: ZohoCustomView[];
  previewViewers: Viewer[];
} {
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
    field("Course_Select", "Course Select", "picklist", COURSES),
    field("Bridging_Maths_NEW", "Bridging Maths", "multiselectpicklist", [
      "Bridging Maths (£195 with any HNC or Top Up HND engineering course)",
    ]),
    field("Call_Requested", "Would you like a call?", "boolean"),
    field("Call_Taken_By", "Call taken by", "userlookup"),
    field("Preferred_Contact_Date_Time", "Preferred Contact Date & Time", "datetime"),
    field("Enquiry", "Your question", "textarea"),
    field("Optional_Supporting_Statment", "Optional Supporting Statement", "textarea"),
    field("Lead_Status", "Lead Status", "picklist", STATES),
    field("Owner", "Lead Owner", "ownerlookup"),
    field("Created_Time", "Created Time", "datetime"),
  ];
  const layoutFields = (apiNames: string[]) =>
    apiNames.map((apiName) => fields.find((candidate) => candidate.api_name === apiName)!);
  const contact = { display_label: "Contact details", fields: layoutFields(["First_Name", "Last_Name", "Email", "Phone"]) };

  // Named as the CRM's two real layouts are.
  const infoRequest: ZohoLayout = {
    id: "L1",
    name: "Sales-Admissions",
    sections: [
      contact,
      {
        display_label: "Enquiry",
        fields: layoutFields([
          "Course",
          "Call_Requested",
          "Call_Taken_By",
          "Preferred_Contact_Date_Time",
          "Enquiry",
          "Optional_Supporting_Statment",
        ]),
      },
      { display_label: "Lead information", fields: layoutFields(["Lead_Source", "Owner", "Created_Time"]) },
    ],
  };
  const admissions: ZohoLayout = {
    id: "L3",
    name: "Admissions NEW",
    sections: [
      contact,
      {
        display_label: "Application",
        fields: layoutFields(["Course_Select", "Bridging_Maths_NEW", "Lead_Status", "Owner"]),
      },
    ],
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
    const course = random() < 0.85 ? lead.Course : pick(COURSES);
    add(admissions, {
      First_Name: lead.First_Name,
      Last_Name: lead.Last_Name,
      Email: random() < 0.3 ? email.toUpperCase() : email,
      Phone: lead.Phone,
      Lead_Source: lead.Lead_Source,
      Course: null,
      Course_Select: course,
      // About one sale in five also ticks Bridging Maths.
      Bridging_Maths_NEW:
        CONVERTED.includes(state) && random() < 0.2
          ? ["Bridging Maths (£195 with any HNC or Top Up HND engineering course)"]
          : [],
      Lead_Status: state,
      Owner: { name: "Admissions Team", id: "U9" },
      Created_Time: daysAgo(daysBack),
      Modified_Time: daysAgo(Math.max(0, daysBack - 3)),
    });
  };

  const firstEnquiries: ZohoRecord[] = [];
  for (let i = 0; i < 260; i++) {
    const source = pickSource();
    const days = Math.floor(random() * 120);
    const owner = pick(OWNERS);
    const lead = add(infoRequest, {
      First_Name: pick(FIRST),
      Last_Name: pick(LAST),
      Email: `sample.lead${i + 1}@example.com`,
      Phone: `01632 96${String(1000 + i).slice(-4)}`,
      Lead_Source: source.name,
      Course: pick(COURSES),
      Call_Requested: random() < 0.45,
      Enquiry: "Sample enquiry text for layout preview.",
      // Recent enquiries carry the form's answers; one in nine has served, whatever its Lead Source says.
      Optional_Supporting_Statment: days < 45 ? statement(i % 9 === 0) : null,
      Lead_Status: null,
      Owner: user(owner),
      Created_Time: daysAgo(days),
      Modified_Time: daysAgo(Math.max(0, days - 1)),
    });
    // Usually the lead's owner takes the call; one time in five a colleague does.
    const callTaker = i % 5 === 0 ? OWNERS[(OWNERS.indexOf(owner) + 1) % OWNERS.length] : owner;
    lead.Call_Taken_By = lead.Call_Requested ? user(callTaker) : null;
    // Book some preferred call times into the current and next few weekdays (office hours).
    if (lead.Call_Requested && random() < 0.35) {
      const dayOffset = Math.floor(random() * 10) - 2;
      const hour = 9 + Math.floor(random() * 8);
      const minute = random() < 0.5 ? 0 : 30;
      const when = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, hour, minute, 0, 0);
      // Skip weekends for sample bookings.
      if (when.getDay() !== 0 && when.getDay() !== 6) {
        lead.Preferred_Contact_Date_Time = when.toISOString();
      }
    }
    firstEnquiries.push(lead);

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
        Call_Taken_By: lead.Owner,
        Enquiry: "Second sample enquiry from the same person.",
        Lead_Status: null,
        Owner: lead.Owner,
        Created_Time: daysAgo(days - 5),
        Modified_Time: daysAgo(days - 5),
      });
    }
  }

  // Enquiries still with a shared owner rather than one of the sales team, as the real CRM has.
  for (let n = 0; n < 14; n++) {
    const days = Math.floor(random() * 45);
    add(infoRequest, {
      First_Name: pick(FIRST),
      Last_Name: pick(LAST),
      Email: `sample.unassigned${n + 1}@example.com`,
      Phone: `01632 97${String(1000 + n).slice(-4)}`,
      Lead_Source: pickSource().name,
      Course: pick(COURSES),
      Call_Requested: false,
      Call_Taken_By: null,
      Enquiry: "Sample enquiry text for layout preview.",
      Lead_Status: null,
      Owner: { name: "Marketing Team", id: "U8" },
      Created_Time: daysAgo(days),
      Modified_Time: daysAgo(days),
    });
  }

  // People who applied without sending an enquiry first.
  for (let j = 0; j < 7; j++) {
    const course = pick(COURSES);
    add(admissions, {
      First_Name: pick(FIRST),
      Last_Name: pick(LAST),
      Email: `direct.applicant${j + 1}@example.com`,
      Phone: "01632 960000",
      Lead_Source: "Application Form",
      Course: null,
      Course_Select: course,
      Bridging_Maths_NEW: j === 0 ? ["Bridging Maths (£195 with any HNC or Top Up HND engineering course)"] : [],
      Lead_Status: pick(CONVERTED),
      Owner: { name: "Admissions Team", id: "U9" },
      Created_Time: daysAgo(20 + j),
      Modified_Time: daysAgo(10 + j),
    });
  }

  // Follow-up tasks, due from twelve days ago to eleven days ahead.
  const tasks: ZohoRecord[] = [];
  const pad = (value: number) => String(value).padStart(2, "0");
  const addTask = (values: Record<string, unknown>, daysFromToday: number, done: boolean) => {
    const due = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysFromToday);
    const closed = new Date(Math.min(now.getTime(), due.getTime() + Math.floor(random() * 60_000_000))).toISOString();
    tasks.push({
      id: `90000000000${2_000_000 + tasks.length + 1}`,
      Due_Date: `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}`,
      Status: done ? "Completed" : pick(OPEN_STATUSES),
      Priority: pick(PRIORITIES),
      Closed_Time: done ? closed : null,
      Created_Time: daysAgo(Math.max(0, 3 - daysFromToday)),
      ...values,
    });
  };
  for (let k = 0; k < 70; k++) {
    const lead = pick(firstEnquiries);
    const daysFromToday = Math.floor(random() * 24) - 12;
    addTask(
      {
        Subject: pick(TASK_SUBJECTS),
        Owner: lead.Owner,
        What_Id: { name: lead.Full_Name, id: lead.id },
        $se_module: "Leads",
      },
      daysFromToday,
      random() < (daysFromToday < 0 ? 0.75 : 0.15),
    );
  }
  // Tasks belonging to another team, as the real CRM will have.
  for (let m = 0; m < 5; m++) {
    addTask({ Subject: "Check applicant documents", Owner: { name: "Admissions Team", id: "U9" } }, m - 2, m === 0);
  }

  // Mon–Fri 09:00–17:00 for each salesperson.
  const availability: ZohoRecord[] = [];
  let availId = 1;
  for (const name of OWNERS) {
    for (const weekday of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) {
      availability.push({
        id: `avail-${availId++}`,
        Owner: user(name),
        Weekday: weekday,
        Start_Time: "09:00",
        End_Time: "17:00",
      });
    }
  }

  return {
    fields,
    layouts: [infoRequest, admissions],
    records,
    tasks,
    availability,
    views: SAMPLE_VIEWS,
    previewViewers: PREVIEW_VIEWERS,
  };
}

/**
 * A few made-up historic students that match sample sales leads by email,
 * phone or name, so the preview can show historic conversions and courses.
 */
export function sampleHistoricStudents(records: ZohoRecord[]): HistoricStudent[] {
  const sales = records.filter((record) => (record.Layout as { name?: string } | undefined)?.name === "Sales-Admissions");
  const emails = new Set(
    records.filter((record) => (record.Layout as { name?: string } | undefined)?.name === "Admissions NEW").map((record) => String(record.Email ?? "").toLowerCase()),
  );
  const open = sales.filter((record) => !emails.has(String(record.Email ?? "").toLowerCase()));
  const picks = [open[0], open[1], open[2], open[10], open[20]].filter(Boolean);
  return picks.map((record, index) => ({
    emailHash: index === 0 ? hashEmail(record.Email) : index === 1 ? "" : hashEmail(record.Email),
    phoneHash: index === 1 ? hashPhone(record.Phone) : "",
    nameHash: index === 2 ? hashName(record.Full_Name) : "",
    course: COURSES[index % COURSES.length],
    startDate: String(record.Created_Time ?? "").slice(0, 10),
  }));
}
