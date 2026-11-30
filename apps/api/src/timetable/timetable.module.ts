import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { TimetableController } from "./timetable.controller.js";
import { TimetableService } from "./timetable.service.js";

@Module({ imports: [IdentityModule], controllers: [TimetableController], providers: [TimetableService] })
export class TimetableModule {}
