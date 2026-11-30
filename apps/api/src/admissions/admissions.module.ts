import { Module } from "@nestjs/common";
import { FileStorageModule } from "../files/files.module.js";
import { IdentityModule } from "../identity/identity.module.js";
import { AdmissionsController, PublicAdmissionsController } from "./admissions.controller.js";
import { AdmissionsService } from "./admissions.service.js";

@Module({ imports: [IdentityModule, FileStorageModule], controllers: [AdmissionsController, PublicAdmissionsController], providers: [AdmissionsService] })
export class AdmissionsModule {}
