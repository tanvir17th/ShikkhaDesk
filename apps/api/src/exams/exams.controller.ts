import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Query, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { componentsSchema, createExamSchema, markEntrySchema, resultRevisionSchema, resultTransitionSchema, type CreateExamInput } from "@shikkhadesk/shared";
import { z } from "zod";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import type { Response } from "express";
import { pdfQuerySchema, sendPdf, type PdfQuery } from "../pdf/documents.service.js";
import { ExamsService } from "./exams.service.js";

const id = z.uuid();

/** FR-053 – FR-060. Institution/campus/assignment scope is enforced in the service. */
@ApiTags("exams")
@ApiBearerAuth()
@Controller({ path: "tenant", version: "1" })
export class ExamsController {
  constructor(private readonly exams: ExamsService) {}

  @Get("exams")
  @RequirePermissions("exam.read")
  list(@CurrentPrincipal() p: Principal, @Query({ schema: z.object({ academicYearId: z.uuid().optional() }) }) q: { academicYearId?: string }) {
    return this.exams.list(p, q.academicYearId);
  }

  @Post("exams")
  @RequirePermissions("exam.manage")
  create(@CurrentPrincipal() p: Principal, @Body({ schema: createExamSchema }) body: CreateExamInput) {
    return this.exams.create(p, body);
  }

  @Get("exam-classes/:examClassId")
  @RequirePermissions("exam.read")
  examClass(@CurrentPrincipal() p: Principal, @Param("examClassId", { schema: id }) examClassId: string) {
    return this.exams.getExamClass(p, examClassId);
  }

  @Put("exam-subjects/:examSubjectId/components")
  @RequirePermissions("exam.manage")
  components(@CurrentPrincipal() p: Principal, @Param("examSubjectId", { schema: id }) examSubjectId: string, @Body({ schema: z.object({ components: componentsSchema }) }) body: { components: z.infer<typeof componentsSchema> }) {
    return this.exams.updateComponents(p, examSubjectId, body.components);
  }

  @Get("exam-classes/:examClassId/marks")
  @RequirePermissions("exam.read")
  marks(@CurrentPrincipal() p: Principal, @Param("examClassId", { schema: id }) examClassId: string, @Query({ schema: z.object({ sectionId: z.uuid(), subjectId: z.uuid() }) }) q: { sectionId: string; subjectId: string }) {
    return this.exams.marksSheet(p, examClassId, q.sectionId, q.subjectId);
  }

  @Put("exam-classes/:examClassId/marks")
  @RequirePermissions("exam.read")
  saveMarks(@CurrentPrincipal() p: Principal, @Param("examClassId", { schema: id }) examClassId: string, @Body({ schema: markEntrySchema }) body: z.infer<typeof markEntrySchema>) {
    return this.exams.saveMarks(p, examClassId, body);
  }

  @Post("exam-classes/:examClassId/compute")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions("exam.read")
  compute(@CurrentPrincipal() p: Principal, @Param("examClassId", { schema: id }) examClassId: string) {
    return this.exams.compute(p, examClassId);
  }

  @Get("exam-classes/:examClassId/results")
  @RequirePermissions("exam.read")
  results(@CurrentPrincipal() p: Principal, @Param("examClassId", { schema: id }) examClassId: string) {
    return this.exams.results(p, examClassId);
  }

  @Post("exam-classes/:examClassId/transition")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions("result.approve")
  transition(@CurrentPrincipal() p: Principal, @Param("examClassId", { schema: id }) examClassId: string, @Body({ schema: resultTransitionSchema }) body: z.infer<typeof resultTransitionSchema>) {
    return this.exams.transition(p, examClassId, body);
  }

  @Post("exam-classes/:examClassId/revisions")
  @RequirePermissions("result.publish")
  revise(@CurrentPrincipal() p: Principal, @Param("examClassId", { schema: id }) examClassId: string, @Body({ schema: resultRevisionSchema }) body: z.infer<typeof resultRevisionSchema>) {
    return this.exams.revise(p, examClassId, body);
  }

  @Get("exam-classes/:examClassId/revisions")
  @RequirePermissions("exam.read")
  revisions(@CurrentPrincipal() p: Principal, @Param("examClassId", { schema: id }) examClassId: string) {
    return this.exams.revisions(p, examClassId);
  }

  @Get("students/:studentId/transcript")
  @RequirePermissions("student.read")
  transcript(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string, @Query({ schema: z.object({ examId: z.uuid().optional() }) }) q: { examId?: string }) {
    return this.exams.transcript(p, studentId, q.examId);
  }

  /** FR-060: official mark sheet as a server-rendered PDF (A4, embedded Bangla fonts). */
  @Get("students/:studentId/transcript.pdf")
  @RequirePermissions("student.read")
  async transcriptPdf(
    @CurrentPrincipal() p: Principal,
    @Param("studentId", { schema: id }) studentId: string,
    @Query({ schema: pdfQuerySchema.extend({ examId: z.uuid().optional() }) }) q: PdfQuery & { examId?: string },
    @Res() res: Response,
  ) {
    const out = await this.exams.transcriptPdf(p, studentId, q.examId, q.lang);
    sendPdf(res, out.pdf, out.fileName);
  }
}
