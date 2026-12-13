import { Module } from "@nestjs/common";
import { RegulatoryRulesController } from "./regulatory-rules.controller";
import { RegulatoryRulesService } from "./regulatory-rules.service";

@Module({
  controllers: [RegulatoryRulesController],
  providers: [RegulatoryRulesService],
  exports: [RegulatoryRulesService]
})
export class RegulationModule {}
