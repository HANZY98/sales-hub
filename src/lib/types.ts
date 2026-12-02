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
