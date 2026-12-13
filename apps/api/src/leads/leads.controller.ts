import { Controller, Post, Get, Body, Param, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { LeadsService, CreateLeadIntentDto } from './leads.service';
import { JwtAuthGuard, type RequestUser } from '../auth/guards/jwt-auth.guard';

@UseGuards(JwtAuthGuard)
@Controller('leads')
export class LeadsController {
  constructor(private readonly leadsService: LeadsService) {}

  @Post('intents')
  async createIntent(@CurrentUser() user: RequestUser, @Body() dto: CreateLeadIntentDto) {
    const userId = user.sub;
    const intent = await this.leadsService.createIntent(userId, dto);
    return {
      success: true,
      data: intent,
    };
  }

  @Get('intents/:siteId')
  async getIntents(@CurrentUser() user: RequestUser, @Param('siteId') siteId: string) {
    const userId = user.sub;
    const intents = await this.leadsService.getIntentsForSite(userId, siteId);
    return {
      success: true,
      data: intents,
    };
  }
}
