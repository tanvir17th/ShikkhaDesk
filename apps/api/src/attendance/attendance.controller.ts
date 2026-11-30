import { Body, Controller, Get, Param, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { attendanceCorrectionSchema, attendanceKeySchema, attendanceSlotsQuerySchema, attendanceSummaryQuerySchema, saveAttendanceSchema, type SaveAttendanceInput } from "@shikkhadesk/shared";
import { z } from "zod";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { AttendanceService } from "./attendance.service.js";

const id = z.uuid();

/** FR-047 – FR-051. Fine-grained scope (assignment / campus) is checked in the service. */
@ApiTags("attendance")
@ApiBearerAuth()
@Controller({ path: "tenant/attendance", version: "1" })
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get("my-sections")
  @RequirePermissions("attendance.read")
  mySections(@CurrentPrincipal() p: Principal) {
    return this.attendance.mySections(p);
  }

  /** FR-047: the day's timetable periods for subject/period-wise attendance. */
  @Get("slots")
  @RequirePermissions("attendance.read")
  slots(@CurrentPrincipal() p: Principal, @Query({ schema: attendanceSlotsQuerySchema }) q: z.infer<typeof attendanceSlotsQuerySchema>) {
    return this.attendance.slots(p, q);
  }

  @Get("sheet")
  @RequirePermissions("attendance.read")
  sheet(@CurrentPrincipal() p: Principal, @Query({ schema: attendanceKeySchema }) q: z.infer<typeof attendanceKeySchema>) {
    return this.attendance.sheet(p, q);
  }

  @Put("sessions")
  // Teachers (attendance.record + assignment) or supervisors (attendance.correct): decided in the service.
  @RequirePermissions("attendance.read")
  save(@CurrentPrincipal() p: Principal, @Body({ schema: saveAttendanceSchema }) body: SaveAttendanceInput) {
    return this.attendance.save(p, body);
  }

  @Post("records/:recordId/corrections")
  @RequirePermissions("attendance.read")
  correct(@CurrentPrincipal() p: Principal, @Param("recordId", { schema: id }) recordId: string, @Body({ schema: attendanceCorrectionSchema }) body: z.infer<typeof attendanceCorrectionSchema>) {
    return this.attendance.correct(p, recordId, body);
  }

  @Get("summary")
  @RequirePermissions("attendance.read")
  summary(@CurrentPrincipal() p: Principal, @Query({ schema: attendanceSummaryQuerySchema }) q: z.infer<typeof attendanceSummaryQuerySchema>) {
    return this.attendance.summary(p, q);
  }

  @Get("students/:studentId")
  @RequirePermissions("student.read")
  student(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string, @Query({ schema: z.object({ academicYearId: z.uuid().optional() }) }) q: { academicYearId?: string }) {
    return this.attendance.studentSummary(p, studentId, q.academicYearId);
  }
}
