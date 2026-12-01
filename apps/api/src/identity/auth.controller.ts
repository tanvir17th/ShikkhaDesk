import { Body, Controller, Get, HttpCode, HttpStatus, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  changePasswordSchema,
  loginSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  refreshSchema,
  studentLoginSchema,
  type StudentLoginInput,
  switchTenantSchema,
  type LoginInput,
  type RefreshInput,
  type SwitchTenantInput,
} from "@shikkhadesk/shared";
import { z } from "zod";
import { AllowWhilePasswordChange, AllowAuthenticated, CurrentPrincipal, Public } from "../authz/decorators.js";
import { onlyAssignmentBound } from "../authz/access-policy.js";
import type { Principal } from "../authz/principal.js";
import { AuthService } from "./auth.service.js";

/** Strict per-IP limits on credential endpoints (SRS 10.1). */
const AUTH_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@ApiTags("auth")
@Controller({ path: "auth", version: "1" })
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post("login")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Sign in with email or mobile number (FR-001)" })
  login(@Body({ schema: loginSchema }) body: LoginInput) {
    return this.auth.login(body);
  }

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post("student-login")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Students: sign in with Student ID + password (FR-001)" })
  studentLogin(@Body({ schema: studentLoginSchema }) body: StudentLoginInput) {
    return this.auth.studentLogin(body);
  }

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Rotate the refresh token and mint a new access token (FR-008)" })
  refresh(@Body({ schema: refreshSchema }) body: RefreshInput) {
    return this.auth.refresh(body.refreshToken);
  }

  @AllowAuthenticated()
  @ApiBearerAuth()
  @Post("switch-tenant")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Switch the active tenant; requires an ACTIVE membership (FR-006)" })
  switchTenant(@CurrentPrincipal() p: Principal, @Body({ schema: switchTenantSchema }) body: SwitchTenantInput) {
    return this.auth.switchTenant(p.userId, p.sessionId, body.tenantId);
  }

  @AllowAuthenticated()
  @AllowWhilePasswordChange()
  @ApiBearerAuth()
  @Get("me")
  async me(@CurrentPrincipal() p: Principal) {
    const me = await this.auth.me(p.userId, p.tenant?.tenantId ?? null);
    // Effective permissions + scopes for UI decisions (navigation, buttons). The server
    // still enforces every request; this is presentation only.
    return {
      ...me,
      mustChangePassword: !!p.mustChangePassword,
      // Teacher workspace hints; the API enforces the same limits on every request.
      teaching: { only: onlyAssignmentBound(p, "student.read"), assignments: p.tenant?.teaching ?? [] },
      activeTenant: me.memberships.find((m) => m.tenantId === p.tenant?.tenantId) ?? null,
      permissions: [...new Set(p.tenant?.grants.flatMap((g) => [...g.permissions]) ?? []), ...p.platformPermissions].sort(),
      grants: p.tenant?.grants.map((g) => ({ roleKey: g.roleKey, scopeType: g.scopeType, institutionId: g.institutionId, campusId: g.campusId })) ?? [],
    };
  }

  @AllowAuthenticated()
  @AllowWhilePasswordChange()
  @ApiBearerAuth()
  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@CurrentPrincipal() p: Principal) {
    await this.auth.logout(p.userId, p.sessionId);
  }

  @AllowAuthenticated()
  @ApiBearerAuth()
  @Post("logout-all")
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAll(@CurrentPrincipal() p: Principal) {
    await this.auth.logoutAll(p.userId);
  }

  @AllowAuthenticated()
  @AllowWhilePasswordChange()
  @ApiBearerAuth()
  @Throttle(AUTH_LIMIT)
  @Post("change-password")
  @HttpCode(HttpStatus.NO_CONTENT)
  async changePassword(@CurrentPrincipal() p: Principal, @Body({ schema: changePasswordSchema }) body: z.infer<typeof changePasswordSchema>) {
    await this.auth.changePassword(p.userId, p.sessionId, p.tenant?.tenantId ?? null, body.currentPassword, body.newPassword);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post("password-reset/request")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: "Request a reset link — identical response whether or not the account exists" })
  async requestReset(@Body({ schema: passwordResetRequestSchema }) body: z.infer<typeof passwordResetRequestSchema>) {
    await this.auth.requestPasswordReset(body.identifier);
    return { status: "accepted" };
  }

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post("password-reset/confirm")
  @HttpCode(HttpStatus.NO_CONTENT)
  async confirmReset(@Body({ schema: passwordResetConfirmSchema }) body: z.infer<typeof passwordResetConfirmSchema>) {
    await this.auth.confirmPasswordReset(body.token, body.newPassword);
  }
}
