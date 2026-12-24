import { Module } from "@nestjs/common";
import { DomainModule } from "../domain";
import { PrismaModule } from "../prisma/prisma.module";
import { SelfUseController } from "./self-use.controller";
import { SelfUseService } from "./self-use.service";

/** The share of the production used at home (ADR-0016). */
@Module({
  imports: [PrismaModule, DomainModule],
  controllers: [SelfUseController],
  providers: [SelfUseService],
  exports: [SelfUseService]
})
export class SelfUseModule {}
