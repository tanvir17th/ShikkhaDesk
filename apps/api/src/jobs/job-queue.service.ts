import { Global, Inject, Injectable, Logger, Module, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import { Queue, Worker, type Job, type JobsOptions } from "bullmq";
import { Redis, type RedisOptions } from "ioredis";
import { ENV, type Env } from "../config/env.js";

/** Every queue the app uses. Workers for each are registered by the owning module. */
export const QUEUES = ["notifications", "exports"] as const;
export type QueueName = (typeof QUEUES)[number];

export type JobHandler<T = unknown> = (job: Job<T>) => Promise<unknown>;

interface Registration {
  handler: JobHandler<never>;
  concurrency: number;
}

export function redisOptions(url: string): RedisOptions {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    username: u.username ? decodeURIComponent(u.username) : undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined,
    db: u.pathname.length > 1 ? Number(u.pathname.slice(1)) : undefined,
    tls: u.protocol === "rediss:" ? {} : undefined,
    // Resolve IPv4 AND IPv6 (Railway's private network can be IPv6-only).
    family: 0,
  };
}

/**
 * BullMQ wrapper (SRS 11.1 "background workers").
 *
 *  • Producers call `add()` AFTER their transaction commits — a job never refers to
 *    data that might roll back.
 *  • Job ids are deterministic (e.g. `absence-<session>`), so enqueueing twice is a no-op.
 *  • Handlers must still be idempotent: BullMQ is at-least-once and retries with backoff.
 *  • Workers run in-process unless JOBS_WORKER_ENABLED=false (split them out when scaling).
 */
@Injectable()
export class JobQueue implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger("JobQueue");
  private readonly options: RedisOptions;
  private readonly clients: Redis[] = [];
  private readonly queues = new Map<QueueName, Queue>();
  private readonly handlers = new Map<QueueName, Registration>();
  private readonly workers: Worker[] = [];

  constructor(@Inject(ENV) private readonly env: Env) {
    this.options = redisOptions(env.REDIS_URL);
  }

  /** Connection errors repeat on every reconnect attempt: log each distinct one at most every 60 s. */
  private readonly lastWarned = new Map<string, number>();
  private warn(msg: string) {
    const now = Date.now();
    if ((this.lastWarned.get(msg) ?? 0) > now - 60_000) return;
    this.lastWarned.set(msg, now);
    this.logger.warn(msg);
  }

  /** BullMQ ≥ 6 under native ESM wants constructed clients, not connection options. */
  private client(extra: RedisOptions) {
    const c = new Redis({ ...this.options, ...extra, lazyConnect: false });
    c.on("error", (e) => this.warn(`redis: ${e.message}`));
    this.clients.push(c);
    return c;
  }

  private queue(name: QueueName) {
    let q = this.queues.get(name);
    if (!q) {
      q = new Queue(name, {
        // Fail fast instead of buffering forever when Redis is down: callers decide what to do.
        connection: this.client({ enableOfflineQueue: false, maxRetriesPerRequest: 1 }),
        prefix: this.env.QUEUE_PREFIX,
        defaultJobOptions: {
          attempts: 4,
          backoff: { type: "exponential", delay: 2_000 },
          removeOnComplete: { age: 7 * 24 * 3600, count: 5_000 },
          removeOnFail: { age: 14 * 24 * 3600 },
        },
      });
      q.on("error", (e) => this.warn(`queue ${name}: ${e.message}`));
      this.queues.set(name, q);
    }
    return q;
  }

  /** Register the processor for a queue (call from a provider's constructor / onModuleInit). */
  register<T>(name: QueueName, handler: JobHandler<T>, concurrency = 2) {
    if (this.handlers.has(name)) throw new Error(`queue ${name} already has a handler`);
    this.handlers.set(name, { handler: handler as JobHandler<never>, concurrency });
  }

  /** Enqueue. `jobId` makes it idempotent: a second add with the same id is ignored by BullMQ. */
  async add<T extends object>(name: QueueName, jobName: string, data: T, opts: JobsOptions & { jobId: string }) {
    if (opts.jobId.includes(":")) throw new Error("BullMQ job ids cannot contain ':'");
    const q = this.queue(name);
    // A fresh Queue connects lazily; with the offline queue disabled, wait for it first.
    await Promise.race([q.waitUntilReady(), new Promise((_, reject) => setTimeout(() => reject(new Error("queue backend unavailable")), 3_000))]);
    return q.add(jobName, data, opts);
  }

  onApplicationBootstrap() {
    if (!this.env.JOBS_WORKER_ENABLED) return;
    for (const [name, reg] of this.handlers) {
      const w = new Worker(name, (job) => reg.handler(job as Job<never>), {
        // Workers block on Redis: they must retry forever (BullMQ requirement).
        connection: this.client({ maxRetriesPerRequest: null }),
        prefix: this.env.QUEUE_PREFIX,
        concurrency: reg.concurrency,
        // Idle workers block on Redis for up to 30 s per poll (a job still wakes them at once):
        // keeps command counts low on per-request-billed Redis such as Upstash.
        drainDelay: 30,
        stalledInterval: 120_000,
      });
      w.on("failed", (job, err) => this.logger.warn(`${name}/${job?.name} ${job?.id} failed (attempt ${job?.attemptsMade}): ${err.message}`));
      w.on("error", (e) => this.warn(`worker ${name}: ${e.message}`));
      this.workers.push(w);
    }
  }

  async onApplicationShutdown() {
    await Promise.allSettled(this.workers.map((w) => w.close()));
    await Promise.allSettled([...this.queues.values()].map((q) => q.close()));
    this.clients.forEach((c) => c.disconnect());
  }
}

@Global()
@Module({ providers: [JobQueue], exports: [JobQueue] })
export class JobsModule {}
