/**
 * Loads leads, tasks, availability, fields and layouts, and who is signed in.
 * Almost everything is read-only. The Calendar tab may update a lead's preferred
 * contact time / call taker, and create, edit or delete Call Availability rows.
 *
 * Inside Zoho it uses the signed-in user's own session, so there is no separate
 * Sales Hub login and it can only load what that user is allowed to see.
 * Opened directly in a browser it shows clearly labelled sample data instead.
 */
import type { HubConfig } from "../config/hub";
import { WEEKDAYS } from "./calendar";
import { loadConversionDates, sampleConversionDates, type ConversionDateMeta } from "./conversion-dates";
import { buildSampleData } from "./demo";
import type { HubData, Viewer, ZohoCustomView, ZohoField, ZohoLayout, ZohoRecord } from "./types";
import { viewName } from "./views";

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

export interface ZohoUser {
  id?: string | number;
  full_name?: string;
  email?: string;
  role?: { name?: string } | null;
  profile?: { name?: string } | null;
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
      /** Every saved filter on the module, or with an Id, that one filter and its rule. */
      getCustomViews(request: { Entity: string; Id?: string }): Promise<unknown>;
    };
    CONFIG: { getCurrentUser(): Promise<{ users?: ZohoUser[] }> };
    API: {
      getAllRecords(request: Record<string, unknown>): Promise<PageResponse>;
      updateRecord(request: { Entity: string; RecordID: string; APIData: Record<string, unknown> }): Promise<unknown>;
      insertRecord(request: { Entity: string; APIData: Record<string, unknown> | Record<string, unknown>[] }): Promise<unknown>;
      deleteRecord(request: { Entity: string; RecordID: string }): Promise<unknown>;
    };
    HTTP: {
      get(request: { url: string; params?: Record<string, string>; headers?: Record<string, string> }): Promise<unknown>;
    };
    UI: { Record: { open(request: { Entity: string; RecordID: string }): Promise<unknown> } };
  };
}

const EMPTY_CONVERSION_META: ConversionDateMeta = {
  requested: 0,
  fromTimeline: 0,
  fromModified: 0,
  missing: 0,
  error: null,
};

declare global {
  interface Window {
    ZOHO?: ZohoSdk;
  }
}

/** A loading failure with a plain explanation and, where known, the steps that fix it. */
export class HubLoadError extends Error {
  constructor(
    readonly title: string,
    message: string,
    readonly steps: string[] = [],
    /** Technical detail worth including in a screenshot. */
    readonly detail = "",
  ) {
    super(message);
  }
}

/**
 * The page address as first loaded. Zoho passes its connection details to a
 * widget in the address ("serviceOrigin"), and the connection script reads
 * them from there, so they are captured before anything can change the address.
 */
const INITIAL_SEARCH = typeof window === "undefined" ? "" : window.location.search;

/** Where Zoho says to connect to, or "" when the address carries no connection details. */
export function serviceOriginFrom(search: string): string {
  return new URLSearchParams(search).get("serviceOrigin") ?? "";
}

function pageAddress(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

/** Zoho loaded the page as a plain link, which gives it no way to read the CRM. */
function linkTabError(): HubLoadError {
  return new HubLoadError(
    "This tab is set up as a link, not a widget",
    "Zoho is showing the page but has not given it a connection to the CRM, which is what happens when the web tab's source is Links. The source needs to be Widgets.",
    [
      "In Zoho, go to Setup > Customization > Modules and Fields > Web Tabs and edit the Sales Hub tab. If the source can't be changed, delete the tab and add a new one.",
      "Set Source to Widgets, and choose to create a new widget.",
      `Name it Sales Hub, set Hosting to External, and set Base URL to ${pageAddress()}`,
      "Save the widget, check the Tab Name still says Sales Hub, choose who can see it, and save the tab.",
      "Open the Sales Hub tab again.",
    ],
    `Page ${pageAddress()} was loaded without Zoho's connection details.`,
  );
}

function noAnswerError(serviceOrigin: string): HubLoadError {
  return new HubLoadError(
    "Zoho did not answer",
    "The page asked Zoho for a connection and got no reply within 15 seconds.",
    [
      `In Zoho, go to Setup > Developer Hub > Widgets and open the Sales Hub widget. Its Base URL must be exactly ${pageAddress()} including the final slash, and its type must be Web Tab.`,
      "Reload Zoho CRM, open the Sales Hub tab and press Try again.",
    ],
    `Asked ${serviceOrigin} to connect ${pageAddress()}.`,
  );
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
  const serviceOrigin = serviceOriginFrom(INITIAL_SEARCH) || serviceOriginFrom(window.location.search);
  // Without connection details Zoho's script has nowhere to send its request, so waiting would be pointless.
  if (!serviceOrigin) return Promise.reject(linkTabError());
  // The connection script reads the details from the current address, so put them back if they have gone.
  if (!serviceOriginFrom(window.location.search)) {
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${INITIAL_SEARCH}${window.location.hash}`);
  }

  connection ??= loadSdk().then(
    () =>
      new Promise<ZohoSdk>((resolve, reject) => {
        const sdk = window.ZOHO;
        if (!sdk?.embeddedApp) {
          reject(new Error("The Zoho connection script loaded but is not usable."));
          return;
        }
        const timer = setTimeout(() => reject(noAnswerError(serviceOrigin)), timeoutMs);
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

/** The signed-in user as the hub needs it, or null when Zoho gave no user id. */
export function toViewer(user: ZohoUser | null | undefined): Viewer | null {
  if (!user || user.id == null || user.id === "") return null;
  return {
    id: String(user.id),
    name: user.full_name ?? "",
    email: user.email ?? "",
    roleName: user.role?.name ?? "",
    profileName: user.profile?.name ?? "",
  };
}

/** The saved filters in a reply from Zoho, whichever way it is wrapped. */
export function customViewsIn(response: unknown): ZohoCustomView[] {
  let body = response;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return [];
    }
  }
  if (Array.isArray(body)) return body as ZohoCustomView[];
  if (!body || typeof body !== "object") return [];
  const views = (body as { custom_views?: unknown }).custom_views;
  if (Array.isArray(views)) return views as ZohoCustomView[];
  return views && typeof views === "object" ? [views as ZohoCustomView] : [];
}

function nameKey(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

/**
 * Reads the saved filters that the hub settings list as lead sources, each
 * with its rule. A filter the signed-in user can't see is simply not returned.
 * Never fails: the lead figures still work without it, and the Setup check
 * says what happened.
 */
export async function loadSourceViews(
  getCustomViews: (request: { Entity: string; Id?: string }) => Promise<unknown>,
  module: string,
  wanted: string[],
  timeoutMs = 10000,
): Promise<Pick<HubData, "views" | "viewNames" | "viewsError">> {
  const keys = wanted.map(nameKey).filter(Boolean);
  if (keys.length === 0) return { views: [], viewNames: [], viewsError: null };
  // The leads must not wait for ever on this, so each request is given a time limit.
  const ask = (request: { Entity: string; Id?: string }) =>
    new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Zoho did not answer within ${timeoutMs / 1000} seconds`)), timeoutMs);
      Promise.resolve()
        .then(() => getCustomViews(request))
        .then(resolve, reject)
        .finally(() => clearTimeout(timer));
    });
  let all: ZohoCustomView[];
  try {
    all = customViewsIn(await ask({ Entity: module }));
  } catch (error) {
    return { views: [], viewNames: [], viewsError: describeError(error) };
  }
  const viewNames = all.map(viewName).filter(Boolean);
  const listed = all.filter((view) => keys.includes(nameKey(viewName(view))) || keys.includes(nameKey(view.name)));

  let viewsError: string | null = null;
  const views = await Promise.all(
    listed.map(async (view) => {
      if (view.id == null) return view;
      // The list gives names; the rule comes with the filter asked for on its own.
      try {
        const detail = customViewsIn(await ask({ Entity: module, Id: String(view.id) }))[0];
        return detail?.criteria ? { ...view, ...detail } : view;
      } catch (error) {
        viewsError ??= describeError(error);
        return view;
      }
    }),
  );
  return { views, viewNames, viewsError };
}

export async function loadHubData(config: HubConfig): Promise<HubData> {
  if (isPreview()) {
    const sample = buildSampleData(new Date());
    const conversionDates = sampleConversionDates(sample.records, config, sample.fields);
    return {
      preview: true,
      ...sample,
      conversionDates,
      conversionDateMeta: {
        requested: Object.keys(conversionDates).length,
        fromTimeline: Object.keys(conversionDates).length,
        fromModified: 0,
        missing: 0,
        error: null,
      },
      availabilityTruncated: false,
      availabilityError: null,
      viewNames: sample.views.map(viewName),
      viewsError: null,
      viewer: null,
      truncated: false,
      loadError: null,
      tasksTruncated: false,
      tasksError: null,
      loadedAt: new Date(),
    };
  }

  const sdk = await connect(15000);
  const allRecords = (entity: string) =>
    fetchAllRecords(
      (params) => sdk.CRM.API.getAllRecords({ Entity: entity, sort_by: "Created_Time", sort_order: "desc", ...params }),
      config.maxPages,
    );

  const [fields, layouts, user, sourceViews, loaded, tasks, availability] = await Promise.all([
    optional(sdk.CRM.META.getFields({ Entity: config.module })),
    optional(sdk.CRM.META.getLayouts({ Entity: config.module })),
    optional(sdk.CRM.CONFIG.getCurrentUser()),
    loadSourceViews((request) => sdk.CRM.META.getCustomViews(request), config.module, config.sourceViews),
    allRecords(config.module),
    // Lead figures still work if tasks can't be read, so a failure here is reported rather than fatal.
    allRecords(config.tasks.module).catch((error: unknown) => ({
      records: [] as ZohoRecord[],
      truncated: false,
      error: describeError(error),
    })),
    allRecords(config.availability.module).catch((error: unknown) => ({
      records: [] as ZohoRecord[],
      truncated: false,
      error: describeError(error),
    })),
  ]);

  // Conversion date = first timeline move into Preparing Enrolment Contract.
  let conversionDates: Record<string, string> = {};
  let conversionDateMeta: ConversionDateMeta = EMPTY_CONVERSION_META;
  try {
    const fieldList = fields?.fields ?? [];
    const loadedDates = await loadConversionDates(
      (request) => sdk.CRM.HTTP.get(request),
      config.module,
      loaded.records,
      config,
      fieldList,
    );
    conversionDates = loadedDates.dates;
    conversionDateMeta = {
      requested: loadedDates.requested,
      fromTimeline: loadedDates.fromTimeline,
      fromModified: loadedDates.fromModified,
      missing: loadedDates.missing,
      error: loadedDates.error,
    };
  } catch (error) {
    conversionDates = sampleConversionDates(loaded.records, config, fields?.fields ?? []);
    conversionDateMeta = {
      requested: Object.keys(conversionDates).length,
      fromTimeline: 0,
      fromModified: Object.keys(conversionDates).length,
      missing: 0,
      error: describeError(error),
    };
  }

  return {
    preview: false,
    fields: fields?.fields ?? [],
    layouts: layouts?.layouts ?? [],
    records: loaded.records,
    tasks: tasks.records,
    ...sourceViews,
    conversionDates,
    conversionDateMeta,
    availability: availability.records,
    availabilityTruncated: availability.truncated,
    availabilityError: availability.error,
    viewer: toViewer(user?.users?.[0]),
    previewViewers: [],
    truncated: loaded.truncated,
    loadError: loaded.error,
    tasksTruncated: tasks.truncated,
    tasksError: tasks.error,
    loadedAt: new Date(),
  };
}

/** Opens a record's normal page in Zoho CRM. */
export function openInZoho(entity: string, recordId: string): void {
  void window.ZOHO?.CRM.UI.Record.open({ Entity: entity, RecordID: recordId });
}

function requireSdk(): ZohoSdk {
  const sdk = window.ZOHO;
  if (!sdk?.CRM?.API) throw new Error("Zoho is not connected.");
  return sdk;
}

/** Sets Preferred Contact Date & Time (and optionally the call taker) on a lead. */
export async function updateLeadCallBooking(
  config: HubConfig,
  leadId: string,
  preferredApi: string,
  start: Date,
  callTaker: { id: string; name: string } | null,
  callTakerApi: string | null,
): Promise<void> {
  if (isPreview()) return;
  const sdk = requireSdk();
  const data: Record<string, unknown> = {
    id: leadId,
    [preferredApi]: start.toISOString(),
  };
  if (callTakerApi && callTaker) {
    data[callTakerApi] = callTaker.id ? { id: callTaker.id } : callTaker.name;
  }
  await sdk.CRM.API.updateRecord({ Entity: config.module, RecordID: leadId, APIData: data });
}

/** Clears Preferred Contact Date & Time on a lead. */
export async function clearLeadCallBooking(config: HubConfig, leadId: string, preferredApi: string): Promise<void> {
  if (isPreview()) return;
  const sdk = requireSdk();
  await sdk.CRM.API.updateRecord({
    Entity: config.module,
    RecordID: leadId,
    APIData: { id: leadId, [preferredApi]: null },
  });
}

export interface AvailabilityWrite {
  ownerId: string;
  ownerName: string;
  weekday: number;
  startMinutes: number;
  endMinutes: number;
}

function availabilityPayload(config: HubConfig, window: AvailabilityWrite): Record<string, unknown> {
  const names = config.availability;
  return {
    [names.owner]: { id: window.ownerId, name: window.ownerName },
    [names.weekday]: WEEKDAYS[window.weekday],
    [names.startTime]: minutesPad(window.startMinutes),
    [names.endTime]: minutesPad(window.endMinutes),
  };
}

function minutesPad(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

export async function insertAvailabilityWindow(config: HubConfig, window: AvailabilityWrite): Promise<string> {
  if (isPreview()) return `preview-${Date.now()}`;
  const sdk = requireSdk();
  const response = (await sdk.CRM.API.insertRecord({
    Entity: config.availability.module,
    APIData: availabilityPayload(config, window),
  })) as { data?: { details?: { id?: string } }[] };
  const id = response?.data?.[0]?.details?.id;
  if (!id) throw new Error("Zoho did not return an id for the new availability window.");
  return String(id);
}

export async function updateAvailabilityWindow(
  config: HubConfig,
  recordId: string,
  window: AvailabilityWrite,
): Promise<void> {
  if (isPreview()) return;
  const sdk = requireSdk();
  await sdk.CRM.API.updateRecord({
    Entity: config.availability.module,
    RecordID: recordId,
    APIData: { id: recordId, ...availabilityPayload(config, window) },
  });
}

export async function deleteAvailabilityWindow(config: HubConfig, recordId: string): Promise<void> {
  if (isPreview()) return;
  const sdk = requireSdk();
  await sdk.CRM.API.deleteRecord({ Entity: config.availability.module, RecordID: recordId });
}
