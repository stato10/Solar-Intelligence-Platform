import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from "class-validator";
import type { InverterVendorId } from "../connectors/inverter-connector.interface";

export class CreateConnectionDto {
  @IsUUID()
  siteId!: string;

  @IsIn(["solaredge", "enphase", "fronius", "sma", "pvoutput", "mock"])
  vendor!: InverterVendorId;

  @IsString()
  @IsNotEmpty()
  apiKey!: string;

  /** Vendor-side plant/site id (required by SolarEdge and PVOutput). */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  externalSystemId?: string;
}
