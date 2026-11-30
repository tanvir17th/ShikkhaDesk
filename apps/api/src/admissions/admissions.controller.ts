import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  admissionApplicationSchema,
  admissionConvertSchema,
  admissionDocumentUpdateSchema,
  admissionListQuerySchema,
  admissionTransitionSchema,
  bdMobileSchema,
  onlineApplicationSchema,
} from "@shikkhadesk/shared";
import { z } from "zod";
import { CurrentPrincipal, Public, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { AdmissionsService } from "./admissions.service.js";

const id = z.uuid();
const staffCreate = admissionApplicationSchema.extend({ institutionId: z.uuid() });

@ApiTags("admissions")
@ApiBearerAuth()
@Controller({ path: "tenant/admissions", version: "1" })
export class AdmissionsController {
  constructor(private readonly admissions: AdmissionsService) {}

  @Get()
  @RequirePermissions("admission.read")
  list(@CurrentPrincipal() p: Principal, @Query({ schema: admissionListQuerySchema }) q: z.infer<typeof admissionListQuerySchema>) {
    return this.admissions.list(p, q);
  }

  @Post()
  @RequirePermissions("admission.manage")
  create(@CurrentPrincipal() p: Principal, @Body({ schema: staffCreate }) body: z.infer<typeof staffCreate>) {
    const { institutionId, ...input } = body;
    return this.admissions.create(p, institutionId, input);
  }

  @Get(":id")
  @RequirePermissions("admission.read")
  get(@CurrentPrincipal() p: Principal, @Param("id", { schema: id }) appId: string) {
    return this.admissions.get(p, appId);
  }

  @Post(":id/transition")
  @RequirePermissions("admission.manage")
  @HttpCode(HttpStatus.OK)
  transition(@CurrentPrincipal() p: Principal, @Param("id", { schema: id }) appId: string, @Body({ schema: admissionTransitionSchema }) body: z.infer<typeof admissionTransitionSchema>) {
    return this.admissions.transition(p, appId, body);
  }

  @Patch(":id/documents/:documentId")
  @RequirePermissions("admission.manage")
  document(
    @CurrentPrincipal() p: Principal,
    @Param("id", { schema: id }) appId: string,
    @Param("documentId", { schema: id }) documentId: string,
    @Body({ schema: admissionDocumentUpdateSchema }) body: z.infer<typeof admissionDocumentUpdateSchema>,
  ) {
    return this.admissions.updateDocument(p, appId, documentId, body);
  }

  @Post(":id/convert")
  @RequirePermissions("admission.manage", "student.manage")
  @HttpCode(HttpStatus.OK)
  convert(@CurrentPrincipal() p: Principal, @Param("id", { schema: id }) appId: string, @Body({ schema: admissionConvertSchema }) body: z.infer<typeof admissionConvertSchema>) {
    return this.admissions.convert(p, appId, body);
  }
}

const slug = z.string().regex(/^[a-z0-9-]{3,40}$/);

/** FR-034 online intake — unauthenticated, rate-limited, tenant resolved from the slug. */
@ApiTags("public")
@Controller({ path: "public/admissions", version: "1" })
export class PublicAdmissionsController {
  constructor(private readonly admissions: AdmissionsService) {}

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get(":tenant")
  options(@Param("tenant", { schema: slug }) tenant: string) {
    return this.admissions.publicOptions(tenant);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post(":tenant")
  submit(@Param("tenant", { schema: slug }) tenant: string, @Body({ schema: onlineApplicationSchema }) body: z.infer<typeof onlineApplicationSchema>) {
    return this.admissions.submitOnline(tenant, body);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Get(":tenant/status")
  status(@Param("tenant", { schema: slug }) tenant: string, @Query({ schema: z.object({ number: z.string().trim().max(24), phone: bdMobileSchema }) }) q: { number: string; phone: string }) {
    return this.admissions.publicStatus(tenant, q.number, q.phone);
  }
}
