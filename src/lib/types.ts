/** Shapes of what Zoho CRM returns. Only the parts the hub reads are listed. */

export type ZohoRecord = { id: string; [apiName: string]: unknown };

export interface ZohoPickOption {
  display_value?: string | null;
  actual_value?: string | null;
}

export interface ZohoField {
  api_name: string;
  field_label?: string;
  display_label?: string;
  data_type?: string;
  pick_list_values?: ZohoPickOption[];
}

export interface ZohoSection {
  display_label?: string;
  name?: string;
  fields?: ZohoField[];
}

export interface ZohoLayout {
  id?: string;
  name?: string;
  sections?: ZohoSection[];
}

/**
 * The rule of a saved filter: either one condition (field, comparator, value)
 * or a group of rules joined by "and" or "or".
 */
export interface ZohoCriteria {
  group_operator?: string;
  group?: ZohoCriteria[];
  comparator?: string;
  field?: { api_name?: string } | string;
  value?: unknown;
}

/** A saved filter (custom view) on a module. */
export interface ZohoCustomView {
  id?: string | number;
  name?: string;
  display_value?: string;
  system_defined?: boolean;
  criteria?: ZohoCriteria | null;
}

/** The person signed in to Zoho CRM. */
export interface Viewer {
  /** Zoho user id. Leads and tasks are matched to their owner by this. */
  id: string;
  name: string;
  email: string;
  roleName: string;
  profileName: string;
}

/** Everything the hub loads in one go. */
export interface HubData {
  /** True when showing made-up sample data outside Zoho. */
  preview: boolean;
  fields: ZohoField[];
  layouts: ZohoLayout[];
  records: ZohoRecord[];
  tasks: ZohoRecord[];
  /** The saved filters listed as lead sources in the hub settings, with their rules, as far as Zoho returned them. */
  views: ZohoCustomView[];
  /** Names of every saved filter on the module that this user can see. */
  viewNames: string[];
  /** Why the saved filters could not be read, when they could not. */
  viewsError: string | null;
  /**
   * Applicant id → first date they entered Preparing Enrolment Contract,
   * read from each applicant's Zoho timeline.
   */
  conversionDates: Record<string, string>;
  /** How the conversion dates were obtained. */
  conversionDateMeta: {
    requested: number;
    fromTimeline: number;
    fromModified: number;
    missing: number;
    error: string | null;
  };
  /** Weekly call-availability rows from the Call Availability module. */
  availability: ZohoRecord[];
  /** True when not every availability row could be loaded. */
  availabilityTruncated: boolean;
  availabilityError: string | null;
  /** The signed-in Zoho user, or null if Zoho did not say who it is. */
  viewer: Viewer | null;
  /** Made-up users to try each view with. Empty inside Zoho. */
  previewViewers: Viewer[];
  /** True when not every lead could be loaded. */
  truncated: boolean;
  loadError: string | null;
  /** True when not every task could be loaded. */
  tasksTruncated: boolean;
  tasksError: string | null;
  loadedAt: Date;
}
