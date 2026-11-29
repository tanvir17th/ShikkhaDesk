import { Inject, Injectable } from "@nestjs/common";
import { isPermission, PLATFORM_ROLE_PERMISSIONS, type Permission, type PlatformRoleKey } from "@shikkhadesk/shared";
import { AppException } from "../common/app-exception.js";
import { CONTROL_DB } from "../database/tokens.js";
import type { ControlPrismaClient } from "../database/prisma.factory.js";
import type { Principal } from "../authz/principal.js";
import type { AccessClaims } from "./token.service.js";

const BLOCKED_TENANT_STATUS = new Set(["SUSPENDED", "ARCHIVED"]);

/**
 * Rebuilds the principal from the database for each request. The access token only
 * says WHO and WHICH session/tenant was selected; WHAT they may do is always read fresh.
 */
@Injectable()
export class PrincipalLoader {
  constructor(@Inject(CONTROL_DB) private readonly db: ControlPrismaClient) {}

  async load(claims: AccessClaims): Promise<Principal> {
    const now = new Date();
    const [user, session] = await Promise.all([
      this.db.user.findUnique({
        where: { id: claims.sub },
        select: { status: true, platformRoles: { where: { revokedAt: null }, select: { role: true } } },
      }),
      this.db.refreshToken.findFirst({
        where: { familyId: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { gt: now } },
        select: { activeTenantId: true },
      }),
    ]);
    if (!user || user.status !== "ACTIVE") throw new AppException("UNAUTHENTICATED", "Please sign in again.");
    if (!session) throw new AppException("TOKEN_REVOKED", "Your session has ended. Please sign in again.");

    const platformRoles = user.platformRoles.map((r) => r.role as PlatformRoleKey);
    const platformPermissions = new Set<Permission>(platformRoles.flatMap((r) => PLATFORM_ROLE_PERMISSIONS[r]));

    let tenant: Principal["tenant"] = null;
    if (claims.tid) {
      // A token minted for tenant A is dead once the session switched to tenant B.
      if (session.activeTenantId !== claims.tid) throw new AppException("TOKEN_REVOKED", "Your active tenant changed. Please refresh your session.");
      const m = await this.db.membership.findUnique({
        where: { tenantId_userId: { tenantId: claims.tid, userId: claims.sub } },
        select: {
          id: true,
          status: true,
          tenant: { select: { status: true } },
          roles: {
            select: {
              scopeType: true,
              institutionId: true,
              campusId: true,
              role: { select: { key: true, permissions: { select: { permissionKey: true } } } },
            },
          },
        },
      });
      if (!m || m.status !== "ACTIVE" || BLOCKED_TENANT_STATUS.has(m.tenant.status)) {
        throw new AppException("MEMBERSHIP_INACTIVE", "You no longer have access to this institution.");
      }
      tenant = {
        tenantId: claims.tid,
        membershipId: m.id,
        grants: m.roles.map((g) => ({
          roleKey: g.role.key,
          scopeType: g.scopeType,
          institutionId: g.institutionId,
          campusId: g.campusId,
          permissions: new Set(g.role.permissions.map((p) => p.permissionKey).filter(isPermission)),
        })),
      };
    }
    return { userId: claims.sub, sessionId: claims.sid, platformRoles, platformPermissions, tenant };
  }
}
