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
  /** Admissions New Blueprint states that count as a sale. */
  convertedStates: string[];
  /** Field API names. null means the hub finds the field itself. */
  fields: {
    email: string;
    source: string;
    state: string | null;
    course: string | null;
  };
  /** Groups with fewer leads than this are tagged "small sample". */
  smallSampleBelow: number;
  /** Safety limit when loading leads, at 200 leads per page. */
  maxPages: number;
}

export const HUB_CONFIG: HubConfig = {
  module: "Leads",

  salesLayoutPatterns: ["info req", "information req", "sales"],
  admissionsLayoutPatterns: ["admission"],

  // An applicant at any of these states, with the same email as a sales lead,
  // is a conversion. Spacing and punctuation are ignored when matching.
  convertedStates: ["Pending Applicant To Sign", "Totara Setting Up", "Enrolled Finished Admissions Process"],

  fields: {
    email: "Email",
    source: "Lead_Source",
    // The picklist that contains the Blueprint states above.
    state: null,
    // The field labelled "Course", or the closest match.
    course: null,
  },

  smallSampleBelow: 5,
  maxPages: 100,
};
