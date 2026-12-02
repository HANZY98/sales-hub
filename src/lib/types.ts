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

/** Everything the hub loads in one go. */
export interface HubData {
  /** True when showing made-up sample data outside Zoho. */
  preview: boolean;
  fields: ZohoField[];
  layouts: ZohoLayout[];
  records: ZohoRecord[];
  userName: string;
  /** True when not every lead could be loaded. */
  truncated: boolean;
  loadError: string | null;
  loadedAt: Date;
}
