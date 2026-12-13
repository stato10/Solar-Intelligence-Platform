import { Body, Controller, Get, HttpCode, Post, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { AppThrottlerGuard, AUTH_THROTTLE } from "../common/throttling";
import { CurrentUser } from "./current-user.decorator";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";
import { JwtAuthGuard, type RequestUser } from "./guards/jwt-auth.guard";
import { AuthService } from "./auth.service";

@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @UseGuards(AppThrottlerGuard)
  @Throttle(AUTH_THROTTLE)
  @Post("register")
  register(@Body() payload: RegisterDto) {
    return this.authService.register(payload);
  }

  @UseGuards(AppThrottlerGuard)
  @Throttle(AUTH_THROTTLE)
  @Post("login")
  login(@Body() payload: LoginDto) {
    return this.authService.login(payload);
  }

  /** Revokes every token issued to the caller (bumps tokenVersion). */
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  @Post("logout")
  logout(@CurrentUser() user: RequestUser) {
    return this.authService.logout(user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Get("me")
  me(@CurrentUser() user: RequestUser) {
    return this.authService.me(user.sub);
  }
}
