import { Module } from "@nestjs/common";
import { FileStorageModule } from "../files/files.module.js";
import { IdentityModule } from "../identity/identity.module.js";
import { InstitutionController } from "./institution.controller.js";

@Module({ imports: [IdentityModule, FileStorageModule], controllers: [InstitutionController] })
export class InstitutionModule {}
