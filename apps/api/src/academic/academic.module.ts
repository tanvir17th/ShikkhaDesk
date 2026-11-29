import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { AcademicController } from "./academic.controller.js";

@Module({ imports: [IdentityModule], controllers: [AcademicController] })
export class AcademicModule {}
