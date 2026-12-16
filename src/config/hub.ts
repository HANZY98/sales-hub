/**
 * Sales Hub settings. This is the only file that needs editing to match the CRM.
 * The "Setup check" tab in the hub shows how each of these was applied.
 */
export interface HubConfig {
  /** CRM module that holds enquiries and applicants. */
  module: string;
  /** Layout names that hold sales leads (not case-sensitive, partial match). */
  salesLayoutPatterns: string[];
  /** Layout names that hold applicants. Checked before the sales patterns. */
  admissionsLayoutPatterns: string[];
  /**
   * Lead sources that mark a sales lead or an applicant. Only used for leads
   * whose layout name matches neither list above (partial match).
   */
  salesSourcePatterns: string[];
  admissionsSourcePatterns: string[];
  /**
   * Lead sources that are the same thing under different names. Their leads
   * are counted together and shown under `name`. Nothing is changed in Zoho;
   * the Setup check still lists each source as Zoho has it.
   */
  sourceGroups: { name: string; sources: string[] }[];
  /**
   * Saved filters on the module in Zoho that mark a lead source, by name. A
   * lead that meets a filter's rule is reported under the filter's name
   * instead of its Lead Source field. The rule itself is read from Zoho each
   * time the hub loads, so it is edited in Zoho, not here. When a lead meets
   * more than one, the first listed wins. The filter must be shared with
   * everyone who uses the hub.
   */
  sourceViews: string[];
  /**
   * The lead sources listed by name in the Lead sources table. Every other
   * source, and leads with no source set, are counted together under
   * `otherSourcesName`. Leave empty to list every source separately. Each
   * lead keeps its own source on the Leads tab.
   */
  shownSources: string[];
  otherSourcesName: string;
  /** Admissions New Blueprint states that count as a sale. */
  convertedStates: string[];
  /**
   * The first day ("YYYY-MM-DD") the application step is counted from. A lead
   * received on or after it becomes an application once the person is at any
   * state on the Admissions New Blueprint. Leads received earlier are counted
   * as they always were, as a sale or not, because the CRM holds no record of
   * the application step for them. "" counts it for every lead.
   */
  funnelFrom: string;
  /**
   * The lead source an applicant is reported under when its record on the
   * admissions layout has no Lead Source set. "" leaves it as no source.
   */
  applicationSourceName: string;
  /**
   * The first day ("YYYY-MM-DD") from which the course of an application is
   * read from the Course Select field on the application record, and its
   * Bridging Maths box is counted. Leads received earlier keep the course
   * they always had. "" reads it for every lead.
   */
  courseSelectFrom: string;
  /**
   * The row of Sales by course that counts Bridging Maths: one for each sale
   * whose Bridging Maths box is ticked, as well as its main course, and one
   * for a sale of the bridging course on its own.
   */
  bridgingMathsName: string;
  /** Field API names. null means the hub finds the field itself. */
  fields: {
    email: string;
    source: string;
    state: string | null;
    course: string | null;
    /** The course picked on the application record (label "Course Select"). "" = not used. */
    courseSelect: string;
    /** The Bridging Maths box on the application record. "" = not used. */
    bridgingMaths: string;
    callTaker: string | null;
    /**
     * Preferred call date/time on the Information Request (label
     * "Preferred Contact Date & Time"). null = find by that label.
     */
    preferredContact: string | null;
  };
  /**
   * Weekly call availability, stored in a Zoho custom module so Sarah can
   * edit everyone's windows and (later) form reallocation can read them.
   * Create the module in Zoho once; the Setup check confirms it loads.
   */
  availability: {
    module: string;
    owner: string;
    weekday: string;
    startTime: string;
    endTime: string;
  };
  /** Call slots on the Calendar tab. */
  calendar: {
    /** Length of each booked call, in minutes. */
    slotMinutes: number;
  };
  /**
   * Who sees the whole company. Everyone else who signs in sees only the leads
   * and tasks they own, so sales colleagues do not need listing here.
   */
  access: {
    /** Zoho role names that see the whole company (not case-sensitive, partial match). */
    companyViewRoles: string[];
    /** Zoho profile names that see the whole company, so an administrator can check every view. */
    companyViewProfiles: string[];
    /** Sign-in emails that see the whole company whatever their role. This file is public, so prefer the fingerprints below. */
    companyViewEmails: string[];
    /**
     * The same, without publishing the address: the SHA-256 of the email in
     * lower case with no spaces. To make one, run in a terminal:
     *   printf 'name@example.com' | shasum -a 256
     */
    companyViewEmailHashes: string[];
  };
  /**
   * The sales team, by first name or full name (not case-sensitive). Only these
   * people can be picked in the company view, are ranked, and have their tasks
   * shown. Leads owned by anyone else still count in the whole-company figures.
   * Leave empty to treat everyone who owns a sales lead as the team.
   */
  team: string[];
  tasks: {
    /** CRM module that holds tasks. */
    module: string;
    /** Task statuses that mean the task is finished. */
    completedStatuses: string[];
  };
  /** Groups with fewer leads than this are tagged "small sample". */
  smallSampleBelow: number;
  /** Safety limit when loading leads or tasks, at 200 records per page. */
  maxPages: number;
}

export const HUB_CONFIG: HubConfig = {
  module: "Leads",

  // The CRM's two Leads layouts, as reported by the Setup check. "Sales-Admissions"
  // holds enquiries and sales leads; "Admissions NEW" holds applicants on the
  // Admissions New Blueprint. Both contain the word "admissions", so the
  // admissions pattern has to be specific enough not to match the sales layout.
  salesLayoutPatterns: ["sales-admissions"],
  admissionsLayoutPatterns: ["admissions new"],

  // The two lead sources in the CRM today: "Information Requests" and "Application Form".
  salesSourcePatterns: ["information request", "info request"],
  admissionsSourcePatterns: ["application form"],

  // The CRM has the same source under two names: "Information Requests" and "Info Request".
  sourceGroups: [{ name: "Information Requests", sources: ["Info Request", "Info Requests", "Information Request"] }],

  // Every enquiry now arrives with the Lead Source "Information Requests"; the
  // "ELCAS" filter saved on Leads in Zoho picks the ELCAS ones out by the
  // answers in the supporting statement. Add other filters here by name.
  sourceViews: ["ELCAS"],

  // The Lead sources table lists these three; everything else is one "Other" row.
  shownSources: ["Information Requests", "Level 3", "ELCAS"],
  otherSourcesName: "Other",

  // An applicant at any state is an application; at any of these states it is
  // a sale as well. Spacing and punctuation are ignored when matching, but
  // spelling is not: the CRM's finished state really is spelt
  // "Enrole/Finished Admissions Process" (confirmed against live leads on
  // 14 Dec 2026), so it is written that way here.
  convertedStates: [
    "Preparing Enrolment Contract",
    "Pending Applicant To Sign",
    "Totara Setting Up",
    "Enrole/Finished Admissions Process",
  ],

  // The application step is counted for leads received from 10 November 2026,
  // when the Admissions New Blueprint was in full use. Anything received before
  // then is counted as it always was.
  funnelFrom: "2026-11-10",

  // An applicant on the admissions layout with no Lead Source of its own came
  // in through the application form, so it is reported under this source.
  applicationSourceName: "Application Form",

  // For leads received from 1 November 2026, the course of an application is
  // the Course Select field on its application record (the plain Course field
  // is empty there), and a ticked Bridging Maths box adds one to the Bridging
  // Maths row. Earlier leads keep the course they had.
  courseSelectFrom: "2026-11-01",
  bridgingMathsName: "Bridging Maths",

  fields: {
    email: "Email",
    source: "Lead_Source",
    // The picklist that contains the Blueprint states above.
    state: null,
    // The field labelled "Course", or the closest match.
    course: null,
    // On the Admissions NEW layout: "Course Select", and the tick box
    // "Bridging Maths (£195 with any HNC or Top Up HND engineering course)".
    // API names confirmed against live records on 16 Dec 2026.
    courseSelect: "Course_Select",
    bridgingMaths: "Bridging_Maths_NEW",
    // Who was selected to take the call: a user field with "call" in its label.
    // A lead counts for its owner and for this person.
    callTaker: null,
    // Form field "Preferred Contact Date & Time" — used as the calendar slot start.
    preferredContact: null,
  },

  // Custom module in Zoho. Create it with: Owner (user), Weekday (Mon–Sun picklist),
  // Start_Time and End_Time (time). Change the API names here if Zoho used different ones.
  availability: {
    module: "Call_Availability",
    owner: "Owner",
    weekday: "Weekday",
    startTime: "Start_Time",
    endTime: "End_Time",
  },

  calendar: {
    slotMinutes: 30,
  },

  access: {
    // Any role with "director" in its name matches. In the CRM today the Sales
    // Director and the sales colleagues all have the role "Sales", so the
    // director is recognised by her sign-in instead (see the fingerprint below).
    companyViewRoles: ["director"],
    companyViewProfiles: ["administrator"],
    companyViewEmails: [],
    // The Sales Director's sign-in.
    companyViewEmailHashes: ["4afa0067022d165d38cfb3051c30c6aa115cee264d126361a8af43a22595d3a0"],
  },

  // Sales leads are also owned by other users (Marketing Team, Admissions Team
  // and others); those count for the company but are not listed as individuals.
  team: ["Demi", "Jonah", "Sarah"],

  tasks: {
    module: "Tasks",
    completedStatuses: ["Completed"],
  },

  smallSampleBelow: 5,
  // 100,000 records. The CRM held 14,357 leads in December 2026.
  maxPages: 500,
};
