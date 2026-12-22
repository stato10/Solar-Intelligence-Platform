import { Module } from "@nestjs/common";
import { EMAIL_SENDER } from "./email-sender.interface";
import { SmtpEmailService } from "./smtp-email.service";

@Module({
  providers: [{ provide: EMAIL_SENDER, useClass: SmtpEmailService }],
  exports: [EMAIL_SENDER]
})
export class EmailModule {}
