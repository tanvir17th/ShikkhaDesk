import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AuditService } from "../audit/audit.service.js";
import { AuthController } from "./auth.controller.js";
import { AuthGuard } from "./auth.guard.js";
import { AuthService } from "./auth.service.js";
import { InMemoryOutbox, NotificationPort } from "./notifications.js";
import { MembershipAdminService } from "./membership-admin.service.js";
import { PasswordService } from "./password.service.js";
import { PrincipalLoader } from "./principal.loader.js";
import { TokenService } from "./token.service.js";

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [
    MembershipAdminService,
    AuthService,
    AuthGuard,
    PasswordService,
    TokenService,
    PrincipalLoader,
    AuditService,
    InMemoryOutbox,
    { provide: NotificationPort, useExisting: InMemoryOutbox },
  ],
  exports: [AuthService, MembershipAdminService, AuthGuard, TokenService, PrincipalLoader, PasswordService, AuditService, NotificationPort, InMemoryOutbox],
})
export class IdentityModule {}
