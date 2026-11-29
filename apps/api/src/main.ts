import "reflect-metadata";
import "dotenv/config";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { configureApp } from "./bootstrap.js";

const app = await NestFactory.create(AppModule, { bufferLogs: false });
const env = configureApp(app);
await app.listen(env.PORT);
console.log(`ShikkhaDesk API on http://localhost:${env.PORT}/api/v1 · docs /api/docs`);
