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
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: true, maxAge: 600 });
  const correlation = new CorrelationMiddleware();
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
