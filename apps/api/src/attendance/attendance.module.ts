import { Module } from "@nestjs/common";
import { CommunicationModule } from "../communication/communication.module.js";
import { IdentityModule } from "../identity/identity.module.js";
import { AttendanceController } from "./attendance.controller.js";
import { AttendanceService } from "./attendance.service.js";

@Module({ imports: [IdentityModule, CommunicationModule], controllers: [AttendanceController], providers: [AttendanceService] })
export class AttendanceModule {}
