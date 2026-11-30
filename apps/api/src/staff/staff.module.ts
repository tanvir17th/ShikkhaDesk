import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { InvitationsModule } from "../invitations/invitations.module.js";
import { StaffAccountsController, StaffAccountsService } from "./staff-accounts.js";
import { StaffController } from "./staff.controller.js";

@Module({ imports: [IdentityModule, InvitationsModule], controllers: [StaffController, StaffAccountsController], providers: [StaffAccountsService] })
export class StaffModule {}
