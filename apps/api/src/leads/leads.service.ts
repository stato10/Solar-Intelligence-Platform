import { Injectable, NotFoundException } from '@nestjs/common';
import { decimalToNumberOrNull } from '../common/decimal';
import { Prisma, PrismaService } from '../prisma/prisma.service';

import { IsIn, IsNumber, IsObject, IsOptional, IsString, MaxLength, Min } from 'class-validator';

const LEAD_SOURCE_TYPES = [
  'cleaning_recommendation',
  'battery_recommendation',
  'ev_recommendation',
  'automation_recommendation',
] as const;

export type LocalLeadSourceType = (typeof LEAD_SOURCE_TYPES)[number];

export class CreateLeadIntentDto {
  @IsString()
  @MaxLength(64)
  siteId!: string;

  @IsIn(LEAD_SOURCE_TYPES)
  sourceType!: LocalLeadSourceType;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  sourceReference?: string;

  @IsString()
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  message?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  estimatedValue?: number;

  @IsOptional()
  @IsObject()
  metadataJson?: Record<string, unknown>;
}

/** Shared demo dashboard site id; it has no row in production. */
export const DEMO_SITE_ID = 'site-demo-001';

export interface LeadIntentView {
  id: string;
  siteId: string | null;
  userId: string;
  sourceType: string;
  sourceReference: string | null;
  title: string;
  message: string | null;
  status: string;
  estimatedValue: number | null;
  metadataJson: unknown;
  createdAt: Date;
  updatedAt: Date;
}

function toLeadIntentView(lead: {
  id: string;
  siteId: string | null;
  userId: string;
  sourceType: string;
  sourceReference: string | null;
  title: string;
  message: string | null;
  status: string;
  estimatedValue: Prisma.Decimal | null;
  metadataJson: unknown;
  createdAt: Date;
  updatedAt: Date;
}): LeadIntentView {
  return { ...lead, estimatedValue: decimalToNumberOrNull(lead.estimatedValue) };
}

@Injectable()
export class LeadsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Leads from the demo dashboard are stored with a null site (the demo site
   * is not a real row); every other site must belong to the caller.
   */
  private async resolveOwnedSiteId(userId: string, siteId: string): Promise<string | null> {
    if (siteId === DEMO_SITE_ID) {
      return null;
    }
    const site = await this.prisma.site.findFirst({
      where: { id: siteId, userId },
      select: { id: true },
    });
    if (!site) {
      throw new NotFoundException('Site not found or does not belong to user');
    }
    return site.id;
  }

  async createIntent(userId: string, dto: CreateLeadIntentDto): Promise<LeadIntentView> {
    const siteId = await this.resolveOwnedSiteId(userId, dto.siteId);
    const lead = await this.prisma.leadIntent.create({
      data: {
        siteId,
        userId,
        sourceType: dto.sourceType,
        sourceReference: dto.sourceReference,
        title: dto.title,
        message: dto.message,
        estimatedValue: dto.estimatedValue,
        metadataJson: (dto.metadataJson ?? {}) as Prisma.InputJsonValue,
        status: 'new_lead',
      },
    });
    return toLeadIntentView(lead);
  }

  async getIntentsForSite(userId: string, siteId: string): Promise<LeadIntentView[]> {
    const ownedSiteId = await this.resolveOwnedSiteId(userId, siteId);
    // Always scope to the requester as well: demo leads share a null site.
    const leads = await this.prisma.leadIntent.findMany({
      where: { siteId: ownedSiteId, userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    return leads.map(toLeadIntentView);
  }
}
