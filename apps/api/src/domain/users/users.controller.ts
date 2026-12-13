import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../auth/current-user.decorator";
import { JwtAuthGuard, type RequestUser } from "../../auth/guards/jwt-auth.guard";
import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import { UsersListQueryDto } from "./dto/users-list-query.dto";
import { UsersService } from "./users.service";

@UseGuards(JwtAuthGuard)
@Controller("users")
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  async findAll(@CurrentUser() user: RequestUser, @Query() query: UsersListQueryDto) {
    // Non-admins may only see their own record.
    if (user.role !== "admin") {
      const self = await this.usersService.findOne(user.sub);
      return {
        success: true,
        data: [self],
        meta: {
          pagination: { page: 1, limit: 1, total: 1, totalPages: 1 }
        }
      };
    }

    const result = await this.usersService.findAll(query);
    return {
      success: true,
      data: result.items,
      meta: {
        pagination: result.pagination
      }
    };
  }

  @Post()
  async create(@CurrentUser() user: RequestUser, @Body() payload: CreateUserDto) {
    // Self-service accounts are created via /auth/register (with a real
    // password). Direct domain-user creation is an admin operation.
    if (user.role !== "admin") {
      throw new ForbiddenException("Only admins can create users directly. Use /auth/register.");
    }
    return {
      success: true,
      data: await this.usersService.create(payload),
    };
  }

  @Get(":id")
  async findOne(@CurrentUser() user: RequestUser, @Param("id") id: string) {
    if (user.role !== "admin" && user.sub !== id) {
      throw new ForbiddenException("You can only view your own user record.");
    }
    return {
      success: true,
      data: await this.usersService.findOne(id),
    };
  }

  @Patch(":id")
  async update(@CurrentUser() user: RequestUser, @Param("id") id: string, @Body() payload: UpdateUserDto) {
    if (user.role !== "admin" && user.sub !== id) {
      throw new ForbiddenException("You can only update your own user record.");
    }
    // Prevent privilege escalation: only admins may change roles.
    if (user.role !== "admin") {
      delete payload.role;
    }
    return {
      success: true,
      data: await this.usersService.update(id, payload),
    };
  }
}
