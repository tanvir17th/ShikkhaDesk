import { Inject, Injectable, Logger } from "@nestjs/common";
import type { CreateExportInput, ReportKey, ReportQuery } from "@shikkhadesk/shared";
import type { Job } from "bullmq";
import { AuditService } from "../audit/audit.service.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { todayIso } from "../common/dates.js";
import { requestContext } from "../common/request-context.js";
import { ENV, type Env } from "../config/env.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { ObjectStorage } from "../files/object-storage.service.js";
import type { ExportJob, Prisma } from "../generated/prisma/client.js";
import { PrincipalLoader } from "../identity/principal.loader.js";
import { JobQueue } from "../jobs/job-queue.service.js";
import { ReportsService } from "./reports.service.js";

interface ExportJobData {
  tenantId: string;
  exportId: string;
  userId: string;
  correlationId: string | null;
}

const DOWNLOAD_URL_TTL = 300; // seconds a signed link stays valid
const BUILD_TIMEOUT_MS = 120_000;

const dto = (j: ExportJob) => ({
  id: j.id,
  report: j.report,
  format: j.format.toLowerCase(),
  status: j.status,
  rowCount: j.rowCount,
  fileName: j.fileName,
  sizeBytes: j.sizeBytes,
  error: j.error,
  downloads: j.downloads,
  createdAt: j.createdAt.toISOString(),
  completedAt: j.completedAt?.toISOString() ?? null,
  availableUntil: j.expiresAt?.toISOString() ?? null,
  expired: !!j.expiresAt && j.expiresAt <= new Date(),
});

/**
 * FR-081/083, NFR-023 — asynchronous exports.
 *
 *   POST  → export_jobs row (QUEUED) + audit "report.export.requested" → BullMQ job
 *   worker → rebuilds the requester's principal (permissions as of NOW), builds the report,
 *            renders CSV/PDF, writes it to PRIVATE object storage, marks READY and audits
 *            "report.exported" (FR-082) in the same transaction
 *   GET   → only the requester can see the job (RLS policy requester_only)
 *   POST …/download → short-lived presigned URL (attachment), audited per download
 */
@Injectable()
export class ExportsService {
  private readonly logger = new Logger("Exports");

  constructor(
    private readonly db: TenantDb,
    private readonly jobs: JobQueue,
    private readonly reports: ReportsService,
    private readonly principals: PrincipalLoader,
    private readonly storage: ObjectStorage,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {
    jobs.register<ExportJobData>("exports", (job) => this.process(job), 2);
  }

  async request(p: Principal, input: CreateExportInput) {
    this.reports.assertAllowed(p, input.report, "report.export");
    const job = await this.db.run(async (tx) => {
      const j = await tx.exportJob.create({
        data: { tenantId: p.tenant!.tenantId, requestedById: p.userId, report: input.report, format: input.format === "pdf" ? "PDF" : "CSV", locale: input.lang, filters: input.filters as Prisma.InputJsonValue },
      });
      await this.audit.inTenant(tx, {
        tenantId: j.tenantId, action: "report.export.requested", targetType: "export_job", targetId: j.id,
        metadata: { report: input.report, format: input.format, filters: input.filters as Prisma.InputJsonValue },
      });
      return j;
    });
    try {
      await this.jobs.add<ExportJobData>("exports", "report-export", { tenantId: job.tenantId, exportId: job.id, userId: p.userId, correlationId: requestContext.get()?.correlationId ?? null }, { jobId: `export-${job.id}`, attempts: 2 });
    } catch (e) {
      this.logger.error(`could not enqueue export ${job.id}: ${(e as Error).message}`);
      await this.db.run((tx) => tx.exportJob.update({ where: { id: job.id }, data: { status: "FAILED", error: "Background processing is unavailable. Please try again shortly.", completedAt: new Date() } }));
      throw new AppException("SERVICE_UNAVAILABLE", "Background exports are temporarily unavailable. Please try again shortly.");
    }
    return dto(job);
  }

  list(p: Principal) {
    return this.db.run(async (tx) => (await tx.exportJob.findMany({ where: { requestedById: p.userId }, orderBy: { createdAt: "desc" }, take: 20 })).map(dto));
  }

  get(p: Principal, id: string) {
    return this.db.run(async (tx) => {
      const j = await tx.exportJob.findUnique({ where: { id } });
      if (!j) throw new AppException("NOT_FOUND", "Export not found.");
      return dto(j);
    });
  }

  async download(p: Principal, id: string) {
    const j = await this.db.run(async (tx) => {
      const j = await tx.exportJob.findUnique({ where: { id } });
      if (!j) throw new AppException("NOT_FOUND", "Export not found.");
      if (j.status !== "READY" || !j.storageKey || !j.fileName) throw new AppException("CONFLICT", "This export isn’t ready yet.");
      if (j.expiresAt! <= new Date()) throw new AppException("CONFLICT", "This export has expired — request a new one.");
      // Exports carry the same data as the report — re-check the permission at download time too.
      this.reports.assertAllowed(p, j.report as ReportKey, "report.export");
      await tx.exportJob.update({ where: { id }, data: { downloads: { increment: 1 } } });
      await this.audit.inTenant(tx, { tenantId: j.tenantId, action: "report.export.downloaded", targetType: "export_job", targetId: j.id, metadata: { report: j.report, format: j.format } });
      return j;
    });
    const url = await this.storage.presignGet(j.storageKey!, j.fileName!, j.format === "PDF" ? "application/pdf" : "text/csv; charset=utf-8", false, DOWNLOAD_URL_TTL);
    return { url, expiresAt: new Date(Date.now() + DOWNLOAD_URL_TTL * 1000).toISOString(), fileName: j.fileName };
  }

  // ── Worker ──────────────────────────────────────────────────────────────────
  async process(job: Job<ExportJobData>) {
    const { tenantId, exportId, userId, correlationId } = job.data;
    // Minimal principal for writing the job's own row (RLS: requester-only) if access is gone.
    const self: Principal = { userId, sessionId: "background-job", platformRoles: [], platformPermissions: new Set(), tenant: { tenantId, membershipId: "", grants: [] } };
    const fail = (message: string) =>
      this.db.run((tx) => tx.exportJob.updateMany({ where: { id: exportId, status: { in: ["QUEUED", "RUNNING"] } }, data: { status: "FAILED", error: message.slice(0, 500), completedAt: new Date() } }), self);

    let p: Principal;
    try {
      p = await this.principals.forJob(userId, tenantId);
    } catch {
      await fail("You no longer have access to this export.");
      return { failed: true };
    }
    return requestContext.run({ correlationId: correlationId ?? `export-${exportId}`, ip: null, userAgent: "export-worker", principal: p }, async () => {
      const row = await this.db.run((tx) => tx.exportJob.findUnique({ where: { id: exportId } }), p);
      if (!row || row.status === "READY" || row.status === "FAILED") return { skipped: true };
      await this.db.run((tx) => tx.exportJob.update({ where: { id: exportId }, data: { status: "RUNNING", startedAt: new Date() } }), p);
      try {
        const key = row.report as ReportKey;
        const filters = row.filters as ReportQuery;
        const lang = row.locale === "bn" ? "bn" : "en";
        const { result, tenant } = await this.reports.buildForExport(p, key, filters, BUILD_TIMEOUT_MS);
        const ext = row.format === "PDF" ? "pdf" : "csv";
        const body = row.format === "PDF" ? await this.reports.renderPdf(result, lang, tenant.name) : Buffer.from(ReportsService.toCsv(result), "utf8");
        const fileName = `${key}-${todayIso()}.${ext}`;
        const storageKey = `tenants/${tenantId}/exports/${exportId}/${fileName}`;
        await this.storage.put(storageKey, body, row.format === "PDF" ? "application/pdf" : "text/csv; charset=utf-8");
        await this.db.run(async (tx) => {
          const now = new Date();
          await tx.exportJob.update({
            where: { id: exportId },
            data: { status: "READY", rowCount: result.rows.length, storageKey, fileName, sizeBytes: body.byteLength, completedAt: now, expiresAt: new Date(now.getTime() + this.env.EXPORT_RETENTION_HOURS * 3600_000), error: null },
          });
          await this.audit.inTenant(tx, {
            tenantId, action: "report.exported", targetType: "export_job", targetId: exportId,
            metadata: { report: key, format: ext, filters: filters as Prisma.InputJsonValue, rows: result.rows.length, async: true, bytes: body.byteLength },
          });
        }, p);
        return { rows: result.rows.length };
      } catch (e) {
        // Business errors (bad filters, access revoked) are final; infrastructure errors retry.
        const final = e instanceof AppException || job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
        if (final) {
          await fail(e instanceof AppException ? e.message : "The export failed. Please try again.");
          this.logger.warn(`export ${exportId} failed: ${(e as Error).message}`);
          return { failed: true };
        }
        await this.db.run((tx) => tx.exportJob.update({ where: { id: exportId }, data: { status: "QUEUED" } }), p);
        throw e;
      }
    });
  }
}
