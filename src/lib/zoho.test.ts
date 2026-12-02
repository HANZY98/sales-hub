import { describe, expect, it } from "vitest";
import { fetchAllRecords, serviceOriginFrom, type PageParams, type PageResponse } from "./zoho";

describe("telling a widget from a plain link", () => {
  it("reads the connection details Zoho adds to a widget's address", () => {
    expect(serviceOriginFrom("?serviceOrigin=https%3A%2F%2Fcrm.zoho.eu&frameorigin=x")).toBe("https://crm.zoho.eu");
  });

  it("finds none when the page was opened as a link", () => {
    expect(serviceOriginFrom("")).toBe("");
    expect(serviceOriginFrom("?name=Jo")).toBe("");
  });
});

function rows(count: number, start = 0) {
  return Array.from({ length: count }, (_, index) => ({ id: String(start + index) }));
}

describe("loading leads page by page", () => {
  it("keeps reading numbered pages until Zoho says there are no more", async () => {
    const calls: PageParams[] = [];
    const result = await fetchAllRecords(async (params) => {
      calls.push(params);
      return params.page === 1
        ? { data: rows(200), info: { more_records: true } }
        : { data: rows(30, 200), info: { more_records: false } };
    }, 100);
    expect(result).toMatchObject({ truncated: false, error: null });
    expect(result.records).toHaveLength(230);
    expect(calls).toEqual([
      { per_page: 200, page: 1 },
      { per_page: 200, page: 2 },
    ]);
  });

  it("follows a page token when Zoho provides one", async () => {
    const calls: PageParams[] = [];
    const result = await fetchAllRecords(async (params) => {
      calls.push(params);
      return params.page_token
        ? { data: rows(5, 200), info: { more_records: false } }
        : { data: rows(200), info: { more_records: true, next_page_token: "abc" } };
    }, 100);
    expect(result.records).toHaveLength(205);
    expect(calls[1]).toEqual({ per_page: 200, page_token: "abc" });
  });

  it("stops at the safety limit and says the result is incomplete", async () => {
    const result = await fetchAllRecords(async () => ({ data: rows(200), info: { more_records: true } }), 3);
    expect(result.records).toHaveLength(600);
    expect(result.truncated).toBe(true);
    expect(result.error).toBeNull();
  });

  it("keeps what was loaded if a later page fails", async () => {
    const result = await fetchAllRecords(async (params) => {
      if (params.page === 2) throw new Error("LIMIT_REACHED");
      return { data: rows(200), info: { more_records: true } };
    }, 100);
    expect(result.records).toHaveLength(200);
    expect(result).toMatchObject({ truncated: true, error: "LIMIT_REACHED" });
  });

  it("fails outright if the first page fails", async () => {
    await expect(fetchAllRecords(async () => Promise.reject(new Error("NO_PERMISSION")), 100)).rejects.toThrow("NO_PERMISSION");
  });

  it("treats an empty or missing response as no leads", async () => {
    const empty = await fetchAllRecords(async () => undefined as unknown as PageResponse, 100);
    expect(empty).toEqual({ records: [], truncated: false, error: null });
  });
});
