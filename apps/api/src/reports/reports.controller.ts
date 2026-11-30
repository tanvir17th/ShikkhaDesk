import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { createExportSchema, exportAuditSchema, REPORTS, reportQuerySchema, type CreateExportInput, type ReportKey, type ReportQuery } from "@shikkhadesk/shared";
import type { Response } from "express";
import { z } from "zod";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { serialize } from "../common/serialize.js";
import { pdfQuerySchema, sendPdf, type PdfQuery } from "../pdf/documents.service.js";
import { DashboardService } from "./dashboard.service.js";
import { ExportsService } from "./exports.service.js";
import { ReportsService } from "./reports.service.js";

const reportKey = z.enum(REPORTS);

@ApiTags("reports")
@ApiBearerAuth()
@Controller({ path: "tenant", version: "1" })
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly dashboard: DashboardService,
    private readonly exports: ExportsService,
  ) {}

  @Get("dashboard")
  @RequirePermissions("dashboard.read")
  kpis(@CurrentPrincipal() p: Principal) {
    return this.dashboard.get(p);
  }

  @Get("reports/:report")
  @RequirePermissions("report.read")
  async run(@CurrentPrincipal() p: Principal, @Param("report", { schema: reportKey }) report: ReportKey, @Query({ schema: reportQuerySchema }) q: ReportQuery) {
    return serialize(await this.reports.run(p, report, q));
  }

  /** FR-082: audited CSV export. */
  @Get("reports/:report/export.csv")
  @RequirePermissions("report.export")
  async csv(@CurrentPrincipal() p: Principal, @Param("report", { schema: reportKey }) report: ReportKey, @Query({ schema: reportQuerySchema }) q: ReportQuery, @Res() res: Response) {
    const out = await this.reports.exportCsv(p, report, q);
    res
      .status(200)
      .setHeader("content-type", "text/csv; charset=utf-8")
      .setHeader("content-disposition", `attachment; filename="${out.filename}"`)
      .setHeader("cache-control", "no-store")
      .send(out.csv);
  }

  /** FR-081: server-rendered PDF (A4, Bangla fonts embedded), audited. Up to 2,000 rows. */
  @Get("reports/:report/export.pdf")
  @RequirePermissions("report.export")
  async pdf(@CurrentPrincipal() p: Principal, @Param("report", { schema: reportKey }) report: ReportKey, @Query({ schema: reportQuerySchema.extend(pdfQuerySchema.shape) }) q: ReportQuery & PdfQuery, @Res() res: Response) {
    const { lang, ...filters } = q;
    const out = await this.reports.exportPdf(p, report, filters, lang);
    sendPdf(res, out.pdf, out.filename);
  }

  // ── Background exports (FR-083, NFR-023) ─────────────────────────────────────
  @Post("exports")
  @RequirePermissions("report.export")
  @HttpCode(HttpStatus.ACCEPTED)
  requestExport(@CurrentPrincipal() p: Principal, @Body({ schema: createExportSchema }) body: CreateExportInput) {
    return this.exports.request(p, body);
  }

  @Get("exports")
  @RequirePermissions("report.export")
  listExports(@CurrentPrincipal() p: Principal) {
    return this.exports.list(p);
  }

  @Get("exports/:id")
  @RequirePermissions("report.export")
  getExport(@CurrentPrincipal() p: Principal, @Param("id", { schema: z.uuid() }) id: string) {
    return this.exports.get(p, id);
  }

  /** Short-lived signed link to the private file; every download is audited. */
  @Post("exports/:id/download")
  @RequirePermissions("report.export")
  @HttpCode(HttpStatus.OK)
  downloadExport(@CurrentPrincipal() p: Principal, @Param("id", { schema: z.uuid() }) id: string) {
    return this.exports.download(p, id);
  }

  /** On-screen print of a report (browser print dialog) is still recorded (FR-082). */
  @Post("reports/export-audit")
  @RequirePermissions("report.export")
  @HttpCode(HttpStatus.OK)
  audit(@CurrentPrincipal() p: Principal, @Body({ schema: exportAuditSchema }) body: z.infer<typeof exportAuditSchema>) {
    return this.reports.auditPrint(p, body);
  }
}
