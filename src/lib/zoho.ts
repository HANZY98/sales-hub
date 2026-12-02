/**
 * Loads leads, fields and layouts. Read-only: this file only calls Zoho's
 * "get" functions and never creates, edits or deletes anything in the CRM.
 *
 * Inside Zoho it uses the signed-in user's own session. Opened directly in a
 * browser it shows clearly labelled sample data instead.
 */
import type { HubConfig } from "../config/hub";
import { buildSampleData } from "./demo";
import type { HubData, ZohoField, ZohoLayout, ZohoRecord } from "./types";

const SDK_URL = "https://live.zwidgets.com/js-sdk/1.5/ZohoEmbededAppSDK.min.js";
const PER_PAGE = 200;

export interface PageParams {
  per_page: number;
  page?: number;
  page_token?: string;
}

export interface PageResponse {
  data?: unknown;
  info?: { more_records?: boolean; next_page_token?: string | null };
}

interface ZohoSdk {
  embeddedApp: {
    on(event: string, handler: (data: unknown) => void): void;
    init(): Promise<unknown>;
  };
  CRM: {
    META: {
      getFields(request: { Entity: string }): Promise<{ fields?: ZohoField[] }>;
      getLayouts(request: { Entity: string }): Promise<{ layouts?: ZohoLayout[] }>;
    };
    CONFIG: { getCurrentUser(): Promise<{ users?: { full_name?: string }[] }> };
    API: { getAllRecords(request: Record<string, unknown>): Promise<PageResponse> };
    UI: { Record: { open(request: { Entity: string; RecordID: string }): Promise<unknown> } };
  };
}

declare global {
  interface Window {
    ZOHO?: ZohoSdk;
  }
}

export function describeError(error: unknown): string {
  if (!error) return "Unknown error";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && "message" in error && error.message) return String(error.message);
  try {
    return JSON.stringify(error);
  } catch {
    return "Unknown error";
  }
}

/**
 * Reads every page of records. If a later page fails, the leads already loaded
 * are kept and the result is marked as incomplete rather than thrown away.
 */
export async function fetchAllRecords(
  getPage: (params: PageParams) => Promise<PageResponse | null | undefined>,
  maxPages: number,
): Promise<{ records: ZohoRecord[]; truncated: boolean; error: string | null }> {
  const records: ZohoRecord[] = [];
  let page = 1;
  let token: string | null = null;

  for (let pagesRead = 1; ; pagesRead++) {
    let response: PageResponse | null | undefined;
    try {
      response = await getPage(token ? { per_page: PER_PAGE, page_token: token } : { per_page: PER_PAGE, page });
    } catch (error) {
      if (records.length === 0) throw error;
      return { records, truncated: true, error: describeError(error) };
    }

    const rows = Array.isArray(response?.data) ? (response.data as ZohoRecord[]) : [];
    records.push(...rows);

    const info = response?.info ?? {};
    if (info.more_records !== true || rows.length === 0) return { records, truncated: false, error: null };
    if (pagesRead >= maxPages) return { records, truncated: true, error: null };

    if (info.next_page_token) {
      token = info.next_page_token;
    } else {
      token = null;
      page++;
    }
  }
}

/** True when the page is opened on its own rather than inside Zoho CRM. */
export function isPreview(): boolean {
  if (new URLSearchParams(window.location.search).get("demo") === "1") return true;
  return window.self === window.top;
}

function loadSdk(): Promise<void> {
  if (window.ZOHO?.embeddedApp) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error("The Zoho connection script did not load. Check the internet connection and try again."));
    document.head.appendChild(script);
  });
}

let connection: Promise<ZohoSdk> | null = null;

function connect(timeoutMs: number): Promise<ZohoSdk> {
  connection ??= loadSdk().then(
    () =>
      new Promise<ZohoSdk>((resolve, reject) => {
        const sdk = window.ZOHO;
        if (!sdk?.embeddedApp) {
          reject(new Error("The Zoho connection script loaded but is not usable."));
          return;
        }
        const timer = setTimeout(
          () => reject(new Error("Zoho did not respond. This page needs to be opened from its tab inside Zoho CRM.")),
          timeoutMs,
        );
        sdk.embeddedApp.on("PageLoad", () => {});
        sdk.embeddedApp.init().then(
          () => {
            clearTimeout(timer);
            resolve(sdk);
          },
          (error) => {
            clearTimeout(timer);
            reject(error);
          },
        );
      }),
  );
  // A failed attempt should not block the next "Try again".
  connection.catch(() => {
    connection = null;
  });
  return connection;
}

/** Resolves to null instead of failing, for information the hub can work without. */
function optional<T>(promise: Promise<T>): Promise<T | null> {
  return promise.then(
    (value) => value,
    () => null,
  );
}

export async function loadHubData(config: HubConfig): Promise<HubData> {
  if (isPreview()) {
    return {
      preview: true,
      ...buildSampleData(new Date()),
      userName: "",
      truncated: false,
      loadError: null,
      loadedAt: new Date(),
    };
  }

  const sdk = await connect(15000);
  const entity = config.module;
  const [fields, layouts, user, loaded] = await Promise.all([
    optional(sdk.CRM.META.getFields({ Entity: entity })),
    optional(sdk.CRM.META.getLayouts({ Entity: entity })),
    optional(sdk.CRM.CONFIG.getCurrentUser()),
    fetchAllRecords(
      (params) => sdk.CRM.API.getAllRecords({ Entity: entity, sort_by: "Created_Time", sort_order: "desc", ...params }),
      config.maxPages,
    ),
  ]);

  return {
    preview: false,
    fields: fields?.fields ?? [],
    layouts: layouts?.layouts ?? [],
    records: loaded.records,
    userName: user?.users?.[0]?.full_name ?? "",
    truncated: loaded.truncated,
    loadError: loaded.error,
    loadedAt: new Date(),
  };
}

/** Opens the lead's normal record page in Zoho CRM. */
export function openInZoho(config: HubConfig, recordId: string): void {
  void window.ZOHO?.CRM.UI.Record.open({ Entity: config.module, RecordID: recordId });
}
