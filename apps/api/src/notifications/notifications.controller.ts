import { Body, Controller, Get, HttpCode, Patch, Post, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard, type RequestUser } from "../auth/guards/jwt-auth.guard";
import { AppThrottlerGuard, AUTH_THROTTLE } from "../common/throttling";
import { ConfirmEmailDto } from "./dto/confirm-email.dto";
import { UpdateNotificationSettingsDto } from "./dto/update-notification-settings.dto";
import { NotificationSettingsService } from "./notification-settings.service";

/** The caller's own settings: the user always comes from the token, never from the request. */
@UseGuards(JwtAuthGuard)
@Controller("notifications")
export class NotificationsController {
  constructor(private readonly settings: NotificationSettingsService) {}

  @Get("settings")
  async get(@CurrentUser() user: RequestUser) {
    return { success: true, data: await this.settings.get(user.sub) };
  }

  @Patch("settings")
  async update(@CurrentUser() user: RequestUser, @Body() payload: UpdateNotificationSettingsDto) {
    return { success: true, data: await this.settings.update(user.sub, payload) };
  }

  @UseGuards(AppThrottlerGuard)
  @Throttle(AUTH_THROTTLE)
  @HttpCode(200)
  @Post("email/code")
  async sendCode(@CurrentUser() user: RequestUser) {
    return { success: true, data: await this.settings.sendCode(user.sub) };
  }

  @UseGuards(AppThrottlerGuard)
  @Throttle(AUTH_THROTTLE)
  @HttpCode(200)
  @Post("email/confirm")
  async confirm(@CurrentUser() user: RequestUser, @Body() payload: ConfirmEmailDto) {
    return { success: true, data: await this.settings.confirmCode(user.sub, payload.code) };
  }
}
