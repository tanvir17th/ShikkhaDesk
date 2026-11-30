import "reflect-metadata";
import "dotenv/config";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

/**
 * Background worker only (BullMQ queues: absence alerts, exports) — no HTTP server.
 * Deploy it as a second service from the same image (`docker-entrypoint.sh worker`) and set
 * JOBS_WORKER_ENABLED=false on the API service; or run just the API with workers inside.
 */
process.env.JOBS_WORKER_ENABLED = "true";
const { AppModule } = await import("./app.module.js");
const app = await NestFactory.createApplicationContext(AppModule, { logger: ["log", "warn", "error"] });
app.enableShutdownHooks();
new Logger("Worker").log("ShikkhaDesk worker started (queues: notifications, exports)");
