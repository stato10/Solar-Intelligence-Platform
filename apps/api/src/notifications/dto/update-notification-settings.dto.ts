import { IsBoolean, IsOptional, Matches } from "class-validator";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const TIME_MESSAGE = { message: "$property must be a time like 07:30" };

export class UpdateNotificationSettingsDto {
  @IsOptional()
  @IsBoolean()
  emailAlerts?: boolean;

  @IsOptional()
  @IsBoolean()
  quietHoursEnabled?: boolean;

  @IsOptional()
  @Matches(TIME, TIME_MESSAGE)
  quietStart?: string;

  @IsOptional()
  @Matches(TIME, TIME_MESSAGE)
  quietEnd?: string;
}
