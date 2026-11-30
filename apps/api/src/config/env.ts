import { z } from "zod";

/** Validated once at boot; the process refuses to start with unsafe config. */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(4000),
  APP_DATABASE_URL: z.string().url(),
  CONTROL_DATABASE_URL: z.string().url(),
  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  JWT_ISSUER: z.string().min(1),
  JWT_AUDIENCE: z.string().min(1),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(600),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(120).default(30),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().min(3),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_FORCE_PATH_STYLE: z.stringbool().default(false),
  S3_AUTO_CREATE_BUCKET: z.stringbool().default(false),
  /** HMAC key for receipt tamper-evidence signatures (FR-066). */
  RECEIPT_SIGNING_SECRET: z.string().min(32),
  /** Shared secret of the sandbox payment gateway's webhook signatures. */
  GATEWAY_SANDBOX_SECRET: z.string().min(32),
  PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  PUBLIC_API_URL: z.string().url().default("http://localhost:4000"),
  /** BullMQ backend (Redis / Valkey). docker compose → localhost:6380. */
  REDIS_URL: z.string().url().default("redis://localhost:6380"),
  /** Key prefix, so several environments (dev, tests) can share one Redis without crosstalk. */
  QUEUE_PREFIX: z.string().regex(/^[a-z0-9_]{1,40}$/).default("shikkhadesk"),
  /** Run the job workers in this process (set false on web-only API replicas). */
  JOBS_WORKER_ENABLED: z.stringbool().default(true),
  /** Outbound messaging adapters. "mock" logs and records the attempt without sending. */
  SMS_PROVIDER: z.enum(["mock", "disabled"]).default("mock"),
  EMAIL_PROVIDER: z.enum(["mock", "disabled"]).default("mock"),
  /** Sandbox payment gateway (test checkout, no real money). Default: on outside production. */
  PAYMENT_SANDBOX_ENABLED: z.stringbool().optional(),
  /** Outbound push adapter. "mock" records + logs (FCM / APNs adapters plug in here). */
  PUSH_PROVIDER: z.enum(["mock", "disabled"]).default("mock"),
  /** Optional explicit Chromium for the PDF renderer (e.g. /usr/bin/chromium in a container). */
  PDF_CHROMIUM_PATH: z.string().optional(),
  /** How long finished background exports stay downloadable. */
  EXPORT_RETENTION_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(72),
  /** Shared with the web app: lets the BFF pass the visitor's IP for rate limits and audit logs. */
  BFF_SHARED_SECRET: z.string().min(32, "BFF_SHARED_SECRET must be at least 32 characters").optional(),
  /** Number of reverse proxies in front of the API (Railway / Render: 1). 0 = use the socket address. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((s) => s.split(",").map((o) => o.trim()).filter(Boolean)),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.JWT_ACCESS_SECRET.startsWith("change-me")) {
    throw new Error("Refusing to start in production with the example JWT secret");
  }
  if (parsed.data.NODE_ENV === "production" && /^change-me/.test(parsed.data.RECEIPT_SIGNING_SECRET)) {
    throw new Error("Refusing to start in production with the example receipt signing secret");
  }
  if (parsed.data.NODE_ENV === "production" && !parsed.data.BFF_SHARED_SECRET) {
    console.warn("[env] BFF_SHARED_SECRET is not set: every visitor shares the web server's rate-limit bucket.");
  }
  return parsed.data;
}

export const ENV = Symbol("ENV");
