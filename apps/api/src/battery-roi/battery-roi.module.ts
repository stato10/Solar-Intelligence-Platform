import { Module } from "@nestjs/common";
import { BatteriesModule } from "../domain/batteries/batteries.module";
import { SolarSystemsModule } from "../domain/solar-systems/solar-systems.module";
import { RegulationModule } from "../regulation/regulation.module";
import { BatteryRoiController } from "./battery-roi.controller";
import { BatteryRoiService } from "./battery-roi.service";

@Module({
  imports: [BatteriesModule, SolarSystemsModule, RegulationModule],
  controllers: [BatteryRoiController],
  providers: [BatteryRoiService]
})
export class BatteryRoiModule {}
