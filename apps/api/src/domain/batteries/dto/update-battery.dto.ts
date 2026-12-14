import { IsNumber, Max, Min, ValidateIf } from "class-validator";
import { BatteryFieldsDto } from "./battery-fields.dto";

/** A battery cannot move to another site; create a new one instead. */
export class UpdateBatteryDto extends BatteryFieldsDto {
  @ValidateIf((_, value) => value !== undefined) @IsNumber() @Min(0.01) @Max(1_000_000) nominalCapacityKwh?: number;
}
