import { Body, Controller, Get, Module, Param, Post, Query, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { portalMonthQuerySchema, portalPaySchema } from "@shikkhadesk/shared";
import { z } from "zod";
import { AllowAuthenticated, CurrentPrincipal } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { FinanceModule } from "../finance/finance.module.js";
import { IdentityModule } from "../identity/identity.module.js";
import type { Response } from "express";
import { pdfQuerySchema, sendPdf, type PdfQuery } from "../pdf/documents.service.js";
import { PortalService } from "./portal.service.js";

const id = z.uuid();

/** Student & guardian self-service (FR-075 – FR-078). portal.self / portal.guardian checked in the service. */
@ApiTags("portal")
@ApiBearerAuth()
@Controller({ path: "tenant/portal", version: "1" })
export class PortalController {
  constructor(private readonly portal: PortalService) {}

  @Get("me")
  @AllowAuthenticated()
  me(@CurrentPrincipal() p: Principal) {
    return this.portal.me(p);
  }

  @Get("students/:studentId/overview")
  @AllowAuthenticated()
  overview(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string) {
    return this.portal.overview(p, studentId);
  }

  @Get("students/:studentId/timetable")
  @AllowAuthenticated()
  timetable(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string) {
    return this.portal.timetable(p, studentId);
  }

  @Get("students/:studentId/attendance")
  @AllowAuthenticated()
  attendance(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string, @Query({ schema: portalMonthQuerySchema }) q: { month?: string }) {
    return this.portal.attendance(p, studentId, q.month);
  }

  @Get("students/:studentId/results")
  @AllowAuthenticated()
  results(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string) {
    return this.portal.results(p, studentId);
  }

  @Get("students/:studentId/results/:resultId/transcript.pdf")
  @AllowAuthenticated()
  async transcriptPdf(
    @CurrentPrincipal() p: Principal,
    @Param("studentId", { schema: id }) studentId: string,
    @Param("resultId", { schema: id }) resultId: string,
    @Query({ schema: pdfQuerySchema }) q: PdfQuery,
    @Res() res: Response,
  ) {
    const out = await this.portal.transcriptPdf(p, studentId, resultId, q.lang);
    sendPdf(res, out.pdf, out.fileName);
  }

  @Get("students/:studentId/fees")
  @AllowAuthenticated()
  fees(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string) {
    return this.portal.fees(p, studentId);
  }

  @Post("payments")
  @AllowAuthenticated()
  payNow(@CurrentPrincipal() p: Principal, @Body({ schema: portalPaySchema }) body: z.infer<typeof portalPaySchema>) {
    return this.portal.payNow(p, body);
  }

  @Get("payments/:paymentId")
  @AllowAuthenticated()
  paymentStatus(@CurrentPrincipal() p: Principal, @Param("paymentId", { schema: id }) paymentId: string) {
    return this.portal.paymentStatus(p, paymentId);
  }

  @Get("receipts/:paymentId")
  @AllowAuthenticated()
  receipt(@CurrentPrincipal() p: Principal, @Param("paymentId", { schema: id }) paymentId: string) {
    return this.portal.receipt(p, paymentId);
  }

  @Get("receipts/:paymentId/receipt.pdf")
  @AllowAuthenticated()
  async receiptPdf(@CurrentPrincipal() p: Principal, @Param("paymentId", { schema: id }) paymentId: string, @Query({ schema: pdfQuerySchema }) q: PdfQuery, @Res() res: Response) {
    const out = await this.portal.receiptPdf(p, paymentId, q.lang);
    sendPdf(res, out.pdf, out.fileName);
  }
}

@Module({ imports: [IdentityModule, FinanceModule], controllers: [PortalController], providers: [PortalService] })
export class PortalModule {}
