import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { SelfUseService } from "./self-use.service";

/** The share of the production used at home (ADR-0016). */
@Module({
  imports: [PrismaModule],
  providers: [SelfUseService],
  exports: [SelfUseService]
})
export class SelfUseModule {}
