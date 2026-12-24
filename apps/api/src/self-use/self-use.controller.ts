import { Controller, Get, Param, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard, type RequestUser } from "../auth/guards/jwt-auth.guard";
import { SelfUseService } from "./self-use.service";

@UseGuards(JwtAuthGuard)
@Controller("self-use")
export class SelfUseController {
  constructor(private readonly selfUse: SelfUseService) {}

  @Get("sites/:siteId")
  async get(@CurrentUser() user: RequestUser, @Param("siteId") siteId: string) {
    return { success: true, data: await this.selfUse.forOwner(siteId, user.sub) };
  }
}
