import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { TenancyController } from "./tenancy.controller.js";

@Module({ imports: [IdentityModule], controllers: [TenancyController] })
export class TenancyModule {}
