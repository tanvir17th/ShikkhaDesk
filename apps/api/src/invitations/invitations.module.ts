import { Body, Controller, Get, HttpCode, HttpStatus, Module, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { acceptInvitationSchema, studentActivateSchema, type StudentActivateInput, createInvitationSchema, invitationTokenSchema, type AcceptInvitationInput } from "@shikkhadesk/shared";
import { z } from "zod";
import { CurrentPrincipal, Public, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { CommunicationModule } from "../communication/communication.module.js";
import { IdentityModule } from "../identity/identity.module.js";
import { StudentAccountsController, StudentAccountsService } from "./student-accounts.js";
import { InvitationsService } from "./invitations.service.js";

const id = z.uuid();
type CreateInput = z.infer<typeof createInvitationSchema>;

/** Staff: issue / list / revoke portal invitations (student.manage, scope-checked in the service). */
@ApiTags("invitations")
@ApiBearerAuth()
@Controller({ path: "tenant", version: "1" })
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get("students/:studentId/portal-access")
  @RequirePermissions("student.read")
  access(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string) {
    return this.invitations.access(p, studentId);
  }

  @Post("students/:studentId/invitations")
  @RequirePermissions("student.manage")
  inviteStudent(@CurrentPrincipal() p: Principal, @Param("studentId", { schema: id }) studentId: string, @Body({ schema: createInvitationSchema }) body: CreateInput) {
    return this.invitations.create(p, { studentId }, body);
  }

  @Post("guardians/:guardianId/invitations")
  @RequirePermissions("student.manage")
  inviteGuardian(@CurrentPrincipal() p: Principal, @Param("guardianId", { schema: id }) guardianId: string, @Body({ schema: createInvitationSchema }) body: CreateInput) {
    return this.invitations.create(p, { guardianId }, body);
  }

  @Post("invitations/:id/revoke")
  @RequirePermissions("student.manage")
  @HttpCode(HttpStatus.OK)
  revoke(@CurrentPrincipal() p: Principal, @Param("id", { schema: id }) invitationId: string) {
    return this.invitations.revoke(p, invitationId);
  }
}

/** Public: a registered student opens their own login with Full Name + Student ID. */
@ApiTags("public")
@Controller({ path: "public/students", version: "1" })
export class PublicStudentActivationController {
  constructor(private readonly invitations: InvitationsService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post("activate")
  @HttpCode(HttpStatus.OK)
  activate(@Body({ schema: studentActivateSchema }) body: StudentActivateInput) {
    return this.invitations.activateStudent(body);
  }
}

/** Public onboarding (`/accept-invite`): rate-limited; the token is the only credential. */
@ApiTags("public")
@Controller({ path: "public/invitations", version: "1" })
export class PublicInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get(":token")
  preview(@Param("token", { schema: invitationTokenSchema }) token: string) {
    return this.invitations.preview(token);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(":token/accept")
  @HttpCode(HttpStatus.OK)
  accept(@Param("token", { schema: invitationTokenSchema }) token: string, @Body({ schema: acceptInvitationSchema }) body: AcceptInvitationInput) {
    return this.invitations.accept(token, body);
  }
}

@Module({ imports: [IdentityModule, CommunicationModule], controllers: [InvitationsController, PublicInvitationsController, PublicStudentActivationController, StudentAccountsController], providers: [InvitationsService, StudentAccountsService], exports: [InvitationsService] })
export class InvitationsModule {}
