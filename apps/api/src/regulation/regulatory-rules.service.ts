import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { resolvePageWindow, toPaginatedResult } from "../domain/common/pagination";
import { Prisma, PrismaService } from "../prisma/prisma.service";
import type { RegulatoryRulesQueryDto } from "./dto/regulatory-rules-query.dto";
import type { RegulatoryRuleEntity } from "./regulatory-rule.entity";
import { bindingFor, inForce, readThreshold, type AssetProfile, type BindingResult } from "./rule-binding";

type RuleRow = Prisma.RegulatoryRuleGetPayload<object>;

const iso = (value: Date | null) => value?.toISOString() ?? null;

function toEntity(row: RuleRow, asOf: Date): RegulatoryRuleEntity {
  const force = inForce(row, asOf);
  const parameters = row.parameters;
  return {
    id: row.id,
    code: row.code,
    jurisdiction: row.jurisdiction,
    category: row.category,
    title: row.title,
    summary: row.summary,
    status: row.status,
    publishedAt: iso(row.publishedAt),
    effectiveDate: iso(row.effectiveDate),
    expiresAt: iso(row.expiresAt),
    applicabilityThreshold: readThreshold(row.applicabilityThreshold),
    parameters:
      typeof parameters === "object" && parameters !== null && !Array.isArray(parameters)
        ? (parameters as Record<string, unknown>)
        : null,
    sourceUrl: row.sourceUrl,
    lastReviewedAt: row.lastReviewedAt.toISOString(),
    inForce: force.binding,
    inForceReason: force.reason
  };
}

export interface ResolvedRule {
  rule: RegulatoryRuleEntity;
  binding: BindingResult;
}

@Injectable()
export class RegulatoryRulesService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: RegulatoryRulesQueryDto, asOf = new Date()) {
    const window = resolvePageWindow(query);
    const where: Prisma.RegulatoryRuleWhereInput = {
      ...(query.jurisdiction ? { jurisdiction: query.jurisdiction } : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(query.status ? { status: query.status } : {})
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.regulatoryRule.findMany({
        where,
        orderBy: [{ jurisdiction: "asc" }, { code: "asc" }],
        skip: window.skip,
        take: window.take
      }),
      this.prisma.regulatoryRule.count({ where })
    ]);
    return toPaginatedResult({ items: rows.map((r) => toEntity(r, asOf)), total }, window);
  }

  async findByCode(code: string, asOf = new Date()): Promise<RegulatoryRuleEntity> {
    const row = await this.prisma.regulatoryRule.findUnique({ where: { code } });
    if (!row) throw new NotFoundException(`Regulatory rule ${code} not found`);
    return toEntity(row, asOf);
  }

  /**
   * Loads rules by code and decides, on the server, whether each binds the
   * asset at `asOf`. Unknown codes are a client error.
   */
  async resolveForAsset(codes: readonly string[], asset: AssetProfile, asOf: Date): Promise<Map<string, ResolvedRule>> {
    const unique = [...new Set(codes)];
    if (unique.length === 0) return new Map();
    const rows = await this.prisma.regulatoryRule.findMany({ where: { code: { in: unique } } });
    const missing = unique.filter((code) => !rows.some((r) => r.code === code));
    if (missing.length > 0) {
      throw new BadRequestException(`Unknown regulatory rule code: ${missing.join(", ")}`);
    }
    return new Map(
      rows.map((row) => [
        row.code,
        {
          rule: toEntity(row, asOf),
          binding: bindingFor(
            { ...row, applicabilityThreshold: readThreshold(row.applicabilityThreshold) },
            asset,
            asOf
          )
        }
      ])
    );
  }
}
