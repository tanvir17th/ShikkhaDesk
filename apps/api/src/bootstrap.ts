import { VersioningType, type INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import helmet from "helmet";
import { z } from "zod";
import { CorrelationMiddleware } from "./common/correlation.middleware.js";
import { loadEnv } from "./config/env.js";

/** Shared by main.ts and the integration tests so both run the exact same pipeline. */
export function configureApp(app: INestApplication) {
  const env = loadEnv();
  app.use(helmet());
  // CSV imports arrive as JSON text (≤ 2 MB of CSV); everything else is far smaller.
  (app as unknown as { useBodyParser: (t: string, o: object) => void }).useBodyParser("json", { limit: "3mb" });
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: true, maxAge: 600 });
  // Behind a platform load balancer (Railway / Render) req.ip should be the caller, not the proxy.
  if (env.TRUST_PROXY_HOPS > 0) (app as unknown as { set: (k: string, v: unknown) => void }).set("trust proxy", env.TRUST_PROXY_HOPS);
  const correlation = new CorrelationMiddleware(env.BFF_SHARED_SECRET);
  app.use(correlation.use.bind(correlation));
  app.setGlobalPrefix("api");
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: "1" });
  app.enableShutdownHooks();

  if (env.NODE_ENV !== "production") {
    const config = new DocumentBuilder()
      .setTitle("ShikkhaDesk API")
      .setDescription("Multi-tenant school & college management platform — SRS v1.1.0")
      .setVersion("0.2.0")
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config, {
      // OpenAPI bodies/params generated straight from the shared Zod schemas.
      standardSchemaConverter: (schema, { schemaType }) =>
        schema instanceof z.ZodType ? { schema: z.toJSONSchema(schema, { io: schemaType, unrepresentable: "any" }) } : undefined,
    });
    SwaggerModule.setup("api/docs", app, document);
  }
  return env;
}
