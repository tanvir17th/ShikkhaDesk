import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { StaffController } from "./staff.controller.js";

@Module({ imports: [IdentityModule], controllers: [StaffController] })
export class StaffModule {}
