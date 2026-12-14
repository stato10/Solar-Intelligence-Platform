import { IsNumber, IsUUID, Max, Min } from "class-validator";
import { BatteryFieldsDto } from "./battery-fields.dto";

export class CreateBatteryDto extends BatteryFieldsDto {
  @IsUUID() siteId!: string;
  @IsNumber() @Min(0.01) @Max(1_000_000) nominalCapacityKwh!: number;
}
