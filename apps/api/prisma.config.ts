import "dotenv/config";
import { defineConfig, env } from "prisma/config";

/**
 * Migrations run as the schema OWNER (DATABASE_URL). The API itself connects with
 * the least-privileged APP_DATABASE_URL / CONTROL_DATABASE_URL roles.
 */
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
