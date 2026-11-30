import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import pg from "pg";

/**
 * Every test run gets its OWN throwaway database:
 *   CREATE DATABASE → prisma migrate deploy (non-destructive) → seed → tests → DROP it.
 * Nothing pre-existing is ever reset or dropped, and parallel CI jobs can't collide.
 */
export default async function setup() {
  const base = parse(readFileSync(new URL("../.env.test", import.meta.url)));
  const dbName = `shikkhadesk_t_${Date.now()}_${process.pid}`;
  const withDb = (url: string) => {
    const u = new URL(url);
    u.pathname = `/${dbName}`;
    return u.toString();
  };

  const admin = new pg.Client({ connectionString: base.DATABASE_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${dbName}"`);
  await admin.query(`GRANT CONNECT ON DATABASE "${dbName}" TO shikkhadesk_app, shikkhadesk_control`);
  await admin.end();

  const env = {
    ...base,
    DATABASE_URL: withDb(base.DATABASE_URL!),
    APP_DATABASE_URL: withDb(base.APP_DATABASE_URL!),
    CONTROL_DATABASE_URL: withDb(base.CONTROL_DATABASE_URL!),
    // Own BullMQ key space: a running dev API sharing the Redis never sees test jobs (and vice versa).
    QUEUE_PREFIX: `sdt_${process.pid}_${Date.now().toString(36)}`,
  };
  // Test workers are spawned after global setup and inherit this environment.
  Object.assign(process.env, env);

  const cwd = fileURLToPath(new URL("..", import.meta.url));
  const childEnv = { ...process.env, ...env };
  execFileSync("npx", ["prisma", "migrate", "deploy"], { cwd, env: childEnv, stdio: "pipe" });
  execFileSync("npx", ["tsx", "prisma/seed.ts"], { cwd, env: childEnv, stdio: "pipe" });

  return async () => {
    const u = new URL(base.REDIS_URL ?? "redis://localhost:6380");
    for (const name of ["notifications", "exports"]) {
      const connection = new Redis({ host: u.hostname, port: Number(u.port || 6379), maxRetriesPerRequest: 1 });
      const q = new Queue(name, { connection, prefix: env.QUEUE_PREFIX });
      await q.obliterate({ force: true }).catch(() => undefined);
      await q.close();
      connection.disconnect();
    }
    const drop = new pg.Client({ connectionString: base.DATABASE_URL });
    await drop.connect();
    await drop.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await drop.end();
  };
}
