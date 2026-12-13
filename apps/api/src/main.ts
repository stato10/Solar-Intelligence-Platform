import { ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { parseCorsOrigins } from "./config/cors";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService);
  const apiPrefix = configService.get<string>("app.apiPrefix") ?? "api/v1";
  const port = configService.get<number>("app.port") ?? 3000;

  // Behind a load balancer / reverse proxy, set TRUST_PROXY_HOPS so req.ip
  // (used for rate limiting) is the client's address, not the proxy's.
  const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
  if (trustProxyHops > 0) {
    app.set("trust proxy", trustProxyHops);
  }

  // AI/aggregate payloads are well under 1mb; reject anything larger.
  app.useBodyParser("json", { limit: "1mb" });
  app.use(helmet());
  app.enableCors({
    origin: parseCorsOrigins(process.env.CORS_ORIGINS, process.env.NODE_ENV),
    methods: ["GET", "POST", "PATCH", "DELETE"],
    allowedHeaders: ["Authorization", "Content-Type", "x-correlation-id"],
    exposedHeaders: ["x-correlation-id"],
    maxAge: 600
  });
  app.enableShutdownHooks();

  app.setGlobalPrefix(apiPrefix);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true
    })
  );

  await app.listen(port);
}

void bootstrap();
