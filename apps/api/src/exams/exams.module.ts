import { CommunicationModule } from "../communication/communication.module.js";
import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { ExamsController } from "./exams.controller.js";
import { ExamsService } from "./exams.service.js";

@Module({ imports: [IdentityModule, CommunicationModule], controllers: [ExamsController], providers: [ExamsService] })
export class ExaminationModule {}
