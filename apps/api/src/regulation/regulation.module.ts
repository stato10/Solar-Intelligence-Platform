import { Module } from "@nestjs/common";
import { ProvidersModule } from "../integrations/providers/providers.module";
import { RegulatoryRulesController } from "./regulatory-rules.controller";
import { RegulatoryRulesService } from "./regulatory-rules.service";
import { SiteCountryService } from "./site-country.service";

@Module({
  imports: [ProvidersModule],
  controllers: [RegulatoryRulesController],
  providers: [RegulatoryRulesService, SiteCountryService],
  exports: [RegulatoryRulesService, SiteCountryService]
})
export class RegulationModule {}
