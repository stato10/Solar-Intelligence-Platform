import { PageOf, PageWindow } from "../../common/pagination";
import { CreateDeviceProfileDto } from "../dto/create-device-profile.dto";
import { UpdateDeviceProfileDto } from "../dto/update-device-profile.dto";
import { DeviceProfileEntity } from "../entities/device-profile.entity";

export const DEVICES_REPOSITORY = Symbol("DEVICES_REPOSITORY");

export interface DevicesListFilter {
  siteId?: string;
  /** Only rows whose site belongs to this user. */
  ownerUserId?: string;
}

export interface DevicesRepository {
  findPage(filter: DevicesListFilter, window: PageWindow): Promise<PageOf<DeviceProfileEntity>>;
  findById(id: string): Promise<DeviceProfileEntity | null>;
  findBySiteId(siteId: string): Promise<DeviceProfileEntity | null>;
  create(payload: CreateDeviceProfileDto): Promise<DeviceProfileEntity>;
  update(id: string, payload: UpdateDeviceProfileDto): Promise<DeviceProfileEntity>;
}
