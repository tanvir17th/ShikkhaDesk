import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { periodsSchema, roomSchema, roomUpdateSchema, timetableEntrySchema, type TimetableEntryInput } from "@shikkhadesk/shared";
import { z } from "zod";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { TimetableService } from "./timetable.service.js";

const id = z.uuid();

@ApiTags("timetable")
@ApiBearerAuth()
@Controller({ path: "tenant/timetable", version: "1" })
export class TimetableController {
  constructor(private readonly timetable: TimetableService) {}

  @Get("rooms")
  @RequirePermissions("timetable.read")
  rooms(@CurrentPrincipal() p: Principal, @Query({ schema: z.object({ campusId: z.uuid().optional(), active: z.enum(["true", "false"]).optional() }) }) q: { campusId?: string; active?: string }) {
    return this.timetable.rooms(p, q.campusId, q.active === "true");
  }

  @Patch("rooms/:id")
  @RequirePermissions("timetable.manage")
  updateRoom(@CurrentPrincipal() p: Principal, @Param("id", { schema: z.uuid() }) id: string, @Body({ schema: roomUpdateSchema }) body: z.infer<typeof roomUpdateSchema>) {
    return this.timetable.updateRoom(p, id, body);
  }

  @Post("rooms")
  @RequirePermissions("timetable.manage")
  createRoom(@CurrentPrincipal() p: Principal, @Body({ schema: roomSchema }) body: z.infer<typeof roomSchema>) {
    return this.timetable.createRoom(p, body);
  }

  @Get("periods")
  @RequirePermissions("timetable.read")
  periods(@CurrentPrincipal() p: Principal, @Query({ schema: z.object({ institutionId: z.uuid() }) }) q: { institutionId: string }) {
    return this.timetable.periods(p, q.institutionId);
  }

  @Put("periods")
  @RequirePermissions("timetable.manage")
  replacePeriods(@CurrentPrincipal() p: Principal, @Body({ schema: periodsSchema }) body: z.infer<typeof periodsSchema>) {
    return this.timetable.replacePeriods(p, body.institutionId, body.periods);
  }

  @Get("sections/:sectionId")
  @RequirePermissions("timetable.read")
  section(@CurrentPrincipal() p: Principal, @Param("sectionId", { schema: id }) sectionId: string, @Query({ schema: z.object({ academicYearId: z.uuid() }) }) q: { academicYearId: string }) {
    return this.timetable.sectionRoutine(p, sectionId, q.academicYearId);
  }

  @Get("mine")
  @RequirePermissions("timetable.read")
  mine(@CurrentPrincipal() p: Principal) {
    return this.timetable.mine(p);
  }

  @Post("check")
  @RequirePermissions("timetable.read")
  @HttpCode(HttpStatus.OK)
  check(@CurrentPrincipal() p: Principal, @Body({ schema: timetableEntrySchema }) body: TimetableEntryInput) {
    return this.timetable.check(p, body);
  }

  @Put("entries")
  @RequirePermissions("timetable.manage")
  upsert(@CurrentPrincipal() p: Principal, @Body({ schema: timetableEntrySchema }) body: TimetableEntryInput) {
    return this.timetable.upsert(p, body);
  }

  @Delete("entries/:id")
  @RequirePermissions("timetable.manage")
  remove(@CurrentPrincipal() p: Principal, @Param("id", { schema: id }) entryId: string) {
    return this.timetable.remove(p, entryId);
  }
}
