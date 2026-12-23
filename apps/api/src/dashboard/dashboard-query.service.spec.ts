import { ConflictException, NotFoundException } from "@nestjs/common";
import { DashboardQueryService } from "./dashboard-query.service";

function service(options: { site: unknown; systems: unknown[] }) {
  const sites = { findOne: jest.fn().mockResolvedValue(options.site) };
  const systems = { findAll: jest.fn().mockResolvedValue({ items: options.systems }) };
  const unused = {} as never;
  return new DashboardQueryService(unused, sites as never, systems as never, unused, unused, unused, unused);
}

describe("DashboardQueryService.aggregateBySiteId", () => {
  it("answers 409 for an owned site without a solar system, so the web shows setup instead of demo data", async () => {
    const query = service({ site: { id: "s1" }, systems: [] });
    await expect(query.aggregateBySiteId("s1", undefined, "u1")).rejects.toBeInstanceOf(ConflictException);
  });

  it("still answers 404 for a missing or foreign site", async () => {
    const query = service({ site: null, systems: [] });
    await expect(query.aggregateBySiteId("s1", undefined, "u1")).rejects.toBeInstanceOf(NotFoundException);
  });
});
