import { Body, Controller, Get, Post, Request, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { AppThrottlerGuard, AUTH_THROTTLE } from "../common/throttling";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";
import { JwtAuthGuard, RequestUser } from "./guards/jwt-auth.guard";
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

  @UseGuards(JwtAuthGuard)
  @Get("me")
  me(@Request() req: { user: RequestUser }) {
    return this.authService.me(req.user.sub);
  }
}
