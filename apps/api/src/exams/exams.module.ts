import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { ExamsController } from "./exams.controller.js";
import { ExamsService } from "./exams.service.js";

@Module({ imports: [IdentityModule], controllers: [ExamsController], providers: [ExamsService] })
export class ExaminationModule {}
