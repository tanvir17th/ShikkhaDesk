import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  bulkInvoiceSchema,
  CONCESSION_STATUS,
  concessionDecisionSchema,
  concessionRequestSchema,
  feeStructureSchema,
  feeTypeSchema,
  initiateOnlinePaymentSchema,
  INVOICE_STATUS,
  manualInvoiceSchema,
  patchOf,
  PAYMENT_METHOD,
  PAYMENT_STATUS,
  recordPaymentSchema,
  reversePaymentSchema,
  voidInvoiceSchema,
  type RecordPaymentInput,
} from "@shikkhadesk/shared";
import { z } from "zod";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import type { Response } from "express";
import { pdfQuerySchema, sendPdf, type PdfQuery } from "../pdf/documents.service.js";
import { FeesService } from "./fees.service.js";
import { PaymentsService } from "./payments.service.js";

const id = z.uuid();
const paging = { page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) };
const isoDate = z.iso.date();
const invoiceListSchema = z.object({
  studentId: z.uuid().optional(), status: z.enum(INVOICE_STATUS).optional(), q: z.string().trim().max(60).optional(),
  overdue: z.stringbool().optional(), ...paging,
});
const paymentListSchema = z.object({
  studentId: z.uuid().optional(), method: z.enum(PAYMENT_METHOD).optional(), status: z.enum(PAYMENT_STATUS).optional(),
  from: isoDate.optional(), to: isoDate.optional(), q: z.string().trim().max(60).optional(), ...paging,
});
const feeTypePatch = patchOf(feeTypeSchema.pick({ name: true, nameBn: true, isActive: true }));

/**
 * Institution → student fees (SRS 5.10). Entirely separate from ShikkhaDesk's own SaaS
 * billing (platform module): different tables, permissions and code paths (BR-008).
 * Scope (institution / campus of the student) is enforced in the services.
 */
@ApiTags("finance")
@ApiBearerAuth()
@Controller({ path: "tenant/finance", version: "1" })
export class FinanceController {
  constructor(
    private readonly fees: FeesService,
    private readonly payments: PaymentsService,
  ) {}

  // Fee configuration (FR-061)
  @Get("fee-types")
  @RequirePermissions("finance.read")
  feeTypes(@CurrentPrincipal() p: Principal, @Query({ schema: z.object({ institutionId: z.uuid().optional() }) }) q: { institutionId?: string }) {
    return this.fees.listFeeTypes(p, q.institutionId);
  }

  @Post("fee-types")
  @RequirePermissions("fee.manage")
  createFeeType(@CurrentPrincipal() p: Principal, @Body({ schema: feeTypeSchema }) body: z.infer<typeof feeTypeSchema>) {
    return this.fees.createFeeType(p, body);
  }

  @Patch("fee-types/:id")
  @RequirePermissions("fee.manage")
  updateFeeType(@CurrentPrincipal() p: Principal, @Param("id", { schema: id }) feeTypeId: string, @Body({ schema: feeTypePatch }) body: z.infer<typeof feeTypePatch>) {
    return this.fees.updateFeeType(p, feeTypeId, body);
  }

  @Get("fee-structures")
  @RequirePermissions("finance.read")
  structures(@CurrentPrincipal() p: Principal, @Query({ schema: z.object({ academicYearId: z.uuid().optional(), classId: z.uuid().optional() }) }) q: { academicYearId?: string; classId?: string }) {
    return this.fees.listStructures(p, q);
  }

  @Post("fee-structures")
  @RequirePermissions("fee.manage")
  createStructure(@CurrentPrincipal() p: Principal, @Body({ schema: feeStructureSchema }) body: z.infer<typeof feeStructureSchema>) {
    return this.fees.createStructure(p, body);
  }

  @Put("fee-structures/:id")
  @RequirePermissions("fee.manage")
  updateStructure(@CurrentPrincipal() p: Principal, @Param("id", { schema: id }) structureId: string, @Body({ schema: feeStructureSchema }) body: z.infer<typeof feeStructureSchema>) {
    return this.fees.updateStructure(p, structureId, body);
  }

  @Delete("fee-structures/:id")
  @RequirePermissions("fee.manage")
  deleteStructure(@CurrentPrincipal() p: Principal, @Param("id", { schema: id }) structureId: string) {
    return this.fees.deleteStructure(p, structureId);
  }

  // Invoicing (FR-062)
  @Post("invoices/bulk")
  @RequirePermissions("invoice.manage")
  @HttpCode(HttpStatus.OK)
  bulk(@CurrentPrincipal() p: Principal, @Body({ schema: bulkInvoiceSchema }) body: z.infer<typeof bulkInvoiceSchema>) {
    return this.fees.bulkGenerate(p, body);
  }

  @Post("invoices")
  @RequirePermissions("invoice.manage")
  createInvoice(@CurrentPrincipal() p: Principal, @Body({ schema: manualInvoiceSchema }) body: z.infer<typeof manualInvoiceSchema>) {
    return this.fees.createManual(p, body);
  }

  @Get("invoices")
  @RequirePermissions("finance.read")
  invoices(@CurrentPrincipal() p: Principal, @Query({ schema: invoiceListSchema }) q: z.infer<typeof invoiceListSchema>) {
    return this.fees.listInvoices(p, q);
  }

  @Get("invoices/:id")
  @RequirePermissions("finance.read")
  invoice(@CurrentPrincipal() p: Principal, @Param("id", { schema: id }) invoiceId: string) {
    return this.fees.getInvoice(p, invoiceId);
  }

  @Post("invoices/:id/void")
  @RequirePermissions("invoice.manage")
  @HttpCode(HttpStatus.OK)
  voidInvoice(@CurrentPrincipal() p: Principal, @Param("id", { schema: id }) invoiceId: string, @Body({ schema: voidInvoiceSchema }) body: z.infer<typeof voidInvoiceSchema>) {
    return this.fees.voidInvoice(p, invoiceId, body.reason);
  }

  // Concessions (FR-063)
  @Get("concessions")
  @RequirePermissions("finance.read")
  concessions(@CurrentPrincipal() p: Principal, @Query({ schema: z.object({ status: z.enum(CONCESSION_STATUS).optional() }) }) q: { status?: (typeof CONCESSION_STATUS)[number] }) {
    return this.fees.listConcessions(p, q.status);
  }

  @Post("concessions")
  @RequirePermissions("invoice.manage")
  requestConcession(@CurrentPrincipal() p: Principal, @Body({ schema: concessionRequestSchema }) body: z.infer<typeof concessionRequestSchema>) {
    return this.fees.requestConcession(p, body);
  }

  @Post("concessions/:id/decision")
  @RequirePermissions("concession.approve")
  @HttpCode(HttpStatus.OK)
  decide(@CurrentPrincipal() p: Principal, @Param("id", { schema: id }) concessionId: string, @Body({ schema: concessionDecisionSchema }) body: z.infer<typeof concessionDecisionSchema>) {
    return this.fees.decideConcession(p, concessionId, body);
  }

  // Collections (FR-064 – FR-069)
  @Get("students/:studentId/account")
  @RequirePermissions("finance.read")
  account(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string) {
    return this.payments.studentAccount(p, studentId);
  }

  @Post("payments")
  @RequirePermissions("payment.record")
  record(@CurrentPrincipal() p: Principal, @Body({ schema: recordPaymentSchema }) body: RecordPaymentInput) {
    return this.payments.record(p, body);
  }

  @Post("payments/online")
  @RequirePermissions("payment.record")
  online(@CurrentPrincipal() p: Principal, @Body({ schema: initiateOnlinePaymentSchema }) body: z.infer<typeof initiateOnlinePaymentSchema>) {
    return this.payments.initiateOnline(p, body);
  }

  @Get("payments")
  @RequirePermissions("finance.read")
  list(@CurrentPrincipal() p: Principal, @Query({ schema: paymentListSchema }) q: z.infer<typeof paymentListSchema>) {
    return this.payments.list(p, q);
  }

  @Get("payments/:id")
  @RequirePermissions("finance.read")
  get(@CurrentPrincipal() p: Principal, @Param("id", { schema: id }) paymentId: string) {
    return this.payments.get(p, paymentId);
  }

  @Get("payments/:id/receipt.pdf")
  @RequirePermissions("finance.read")
  async receiptPdf(@CurrentPrincipal() p: Principal, @Param("id", { schema: id }) paymentId: string, @Query({ schema: pdfQuerySchema }) q: PdfQuery, @Res() res: Response) {
    const out = await this.payments.receiptPdf(p, paymentId, q.lang);
    sendPdf(res, out.pdf, out.fileName);
  }

  @Post("payments/:id/reverse")
  @RequirePermissions("payment.reverse")
  @HttpCode(HttpStatus.OK)
  reverse(@CurrentPrincipal() p: Principal, @Param("id", { schema: id }) paymentId: string, @Body({ schema: reversePaymentSchema }) body: z.infer<typeof reversePaymentSchema>) {
    return this.payments.reverse(p, paymentId, body);
  }
}
