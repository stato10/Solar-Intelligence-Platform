import {
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min
} from "class-validator";
import { IsNotFutureDate } from "../../../common/validation/is-not-future-date";

export class UpdateSolarSystemDto {
  @IsOptional()
  @IsString()
  siteId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  systemSizeKw?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(90)
  tilt?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(360)
  azimuth?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  panelWattage?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  panelEfficiency?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  panelCount?: number;

  @IsOptional()
  @IsString()
  panelType?: string;

  @IsOptional()
  @IsString()
  inverterType?: string;

  @IsOptional()
  @IsDateString()
  installationDate?: string;

  /** Send null to clear a date that turned out to be wrong (IsOptional lets null through). */
  @IsOptional()
  @IsDateString()
  @IsNotFutureDate()
  lastCleaningDate?: string | null;
}
