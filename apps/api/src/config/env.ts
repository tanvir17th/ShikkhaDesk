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
  return parsed.data;
}

export const ENV = Symbol("ENV");
