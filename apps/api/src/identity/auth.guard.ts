import { Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { AppException } from "../common/app-exception.js";
import { requestContext } from "../common/request-context.js";
import { ALLOWED_WHILE_PASSWORD_CHANGE, IS_PUBLIC } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { PrincipalLoader } from "./principal.loader.js";
import { TokenService } from "./token.service.js";

/** Global guard #1: authenticates every non-@Public route. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly principals: PrincipalLoader,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<Request & { principal?: Principal }>();
    const header = req.header("authorization") ?? "";
    const [scheme, token] = header.split(" ");
    if (scheme?.toLowerCase() !== "bearer" || !token) throw new AppException("UNAUTHENTICATED", "Please sign in.");

    let claims;
    try {
      claims = await this.tokens.verifyAccess(token);
    } catch (err) {
      const expired = err instanceof Error && err.name === "TokenExpiredError";
      throw new AppException(expired ? "TOKEN_EXPIRED" : "UNAUTHENTICATED", expired ? "Your session expired." : "Please sign in.");
    }
    if (claims.typ !== "access") throw new AppException("UNAUTHENTICATED", "Please sign in.");

    // NOTE: any client-sent tenant header/body is ignored — tenant comes only from the
    // verified session + an ACTIVE membership (BR-002, SRS 7.3).
    const principal = await this.principals.load(claims);
    if (principal.mustChangePassword && !this.reflector.getAllAndOverride<boolean>(ALLOWED_WHILE_PASSWORD_CHANGE, [ctx.getHandler(), ctx.getClass()])) {
      throw new AppException("PASSWORD_CHANGE_REQUIRED", "Choose a new password before continuing.");
    }
    req.principal = principal;
    const store = requestContext.get();
    if (store) store.principal = principal;
    return true;
  }
}
