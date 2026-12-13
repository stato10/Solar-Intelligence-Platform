import { Module } from "@nestjs/common";
import { SitesModule } from "../sites/sites.module";
import { BatteriesController } from "./batteries.controller";
import { BatteriesService } from "./batteries.service";
import { BATTERIES_REPOSITORY } from "./repositories/batteries.repository";
import { PrismaBatteriesRepository } from "./repositories/prisma-batteries.repository";

@Module({
  imports: [SitesModule],
  controllers: [BatteriesController],
  providers: [BatteriesService, { provide: BATTERIES_REPOSITORY, useClass: PrismaBatteriesRepository }],
  exports: [BatteriesService]
})
export class BatteriesModule {}
