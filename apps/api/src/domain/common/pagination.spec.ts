import { resolvePageWindow, toPaginatedResult } from "./pagination";

describe("resolvePageWindow", () => {
  it("defaults to page 1 of 20", () => {
    expect(resolvePageWindow({})).toEqual({ page: 1, limit: 20, skip: 0, take: 20 });
  });

  it("computes the offset for later pages", () => {
    expect(resolvePageWindow({ page: 3, limit: 10 })).toEqual({ page: 3, limit: 10, skip: 20, take: 10 });
  });

  it("clamps out-of-range values", () => {
    expect(resolvePageWindow({ page: 0, limit: 0 })).toMatchObject({ page: 1, limit: 1 });
    expect(resolvePageWindow({ page: -4, limit: 5000 })).toMatchObject({ page: 1, limit: 100, take: 100 });
  });
});

describe("toPaginatedResult", () => {
  it("reports total pages from the database count", () => {
    const window = resolvePageWindow({ page: 2, limit: 2 });
    expect(toPaginatedResult({ items: ["c", "d"], total: 5 }, window)).toEqual({
      items: ["c", "d"],
      pagination: { page: 2, limit: 2, total: 5, totalPages: 3 }
    });
  });

  it("reports one page when there are no rows", () => {
    const result = toPaginatedResult({ items: [], total: 0 }, resolvePageWindow({}));
    expect(result.pagination.totalPages).toBe(1);
  });
});
