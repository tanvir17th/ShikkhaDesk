import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { exportAuditSchema, REPORTS, reportQuerySchema, type ReportKey, type ReportQuery } from "@shikkhadesk/shared";
import type { Response } from "express";
import { z } from "zod";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { serialize } from "../common/serialize.js";
import { DashboardService } from "./dashboard.service.js";
import { ReportsService } from "./reports.service.js";

const reportKey = z.enum(REPORTS);

@ApiTags("reports")
@ApiBearerAuth()
@Controller({ path: "tenant", version: "1" })
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly dashboard: DashboardService,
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

  /** Called by the web app right before it opens the print-to-PDF view (FR-082). */
  @Post("reports/export-audit")
  @RequirePermissions("report.export")
  @HttpCode(HttpStatus.OK)
  audit(@CurrentPrincipal() p: Principal, @Body({ schema: exportAuditSchema }) body: z.infer<typeof exportAuditSchema>) {
    return this.reports.auditPrint(p, body);
  }
}
