import { createParamDecorator, SetMetadata, type ExecutionContext } from "@nestjs/common";
import type { Permission } from "@shikkhadesk/shared";
import type { Principal } from "./principal.js";

export const IS_PUBLIC = "authz:public";
export const ANY_AUTHENTICATED = "authz:any-authenticated";
export const REQUIRED_PERMISSIONS = "authz:permissions";

export interface PermissionRequirement {
  permissions: Permission[];
  /** Route param holding a campus/institution id: the permission must cover THAT resource. */
  scope?: { campusParam?: string; institutionParam?: string };
}

/** No authentication. Use sparingly (login, health, password reset). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Any signed-in user, no tenant permission needed (e.g. /auth/me, tenant switch). */
export const AllowAuthenticated = () => SetMetadata(ANY_AUTHENTICATED, true);

/**
 * Deny-by-default: a route without @Public, @AllowAuthenticated or @RequirePermissions
 * is rejected with 403 even for authenticated users.
 */
export function RequirePermissions(...args: [...Permission[]] | [...Permission[], PermissionRequirement["scope"]]) {
  const last = args.at(-1);
  const scope = typeof last === "object" ? last : undefined;
  const permissions = (scope ? args.slice(0, -1) : args) as Permission[];
  return SetMetadata(REQUIRED_PERMISSIONS, { permissions, scope } satisfies PermissionRequirement);
}

export const CurrentPrincipal = createParamDecorator((_: unknown, ctx: ExecutionContext): Principal => {
  const principal = ctx.switchToHttp().getRequest<{ principal?: Principal }>().principal;
  if (!principal) throw new Error("CurrentPrincipal used on a route without authentication");
  return principal;
});

/** Usable even while a password change is required (who am I, sign out, change the password). */
export const ALLOWED_WHILE_PASSWORD_CHANGE = "allowedWhilePasswordChange";
export const AllowWhilePasswordChange = () => SetMetadata(ALLOWED_WHILE_PASSWORD_CHANGE, true);
