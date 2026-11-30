import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { AttendanceController } from "./attendance.controller.js";
import { AttendanceService } from "./attendance.service.js";

@Module({ imports: [IdentityModule], controllers: [AttendanceController], providers: [AttendanceService] })
export class AttendanceModule {}
