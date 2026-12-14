import { NotFoundException } from "@nestjs/common";
import type { SitesService } from "../sites/sites.service";
import { BatteriesService } from "./batteries.service";
import type { BatteryEntity } from "./entities/battery.entity";
import type { BatteriesRepository } from "./repositories/batteries.repository";

const stored = {
  id: "b1", siteId: "s1", nominalCapacityKwh: 10, dataAccessLevel: "private", provenance: {},
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z"
} as unknown as BatteryEntity;

describe("BatteriesService concurrent delete", () => {
  // The battery exists when it is read, but is gone by the time it is written.
  const repository: BatteriesRepository = {
    findPage: jest.fn(),
    findById: jest.fn().mockResolvedValue(stored),
    create: jest.fn(),
    update: jest.fn().mockResolvedValue(null),
    delete: jest.fn().mockResolvedValue(false)
  };
  const sites = { findOne: jest.fn().mockResolvedValue({ id: "s1" }) } as unknown as SitesService;
  const service = new BatteriesService(sites, repository);

  it("answers 404 instead of 500 on update", async () => {
    await expect(service.update("b1", { cycleCount: 1 }, "u1")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("answers 404 instead of 500 on delete", async () => {
    await expect(service.remove("b1", "u1")).rejects.toBeInstanceOf(NotFoundException);
  });
});
