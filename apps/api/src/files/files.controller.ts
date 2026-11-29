import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { uploadIntentSchema, type UploadIntentInput } from "@shikkhadesk/shared";
import { z } from "zod";
import { AllowAuthenticated, CurrentPrincipal } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { FilesService } from "./files.service.js";

/** Per-purpose permission checks happen in FilesService; a tenant is always required. */
@ApiTags("files")
@ApiBearerAuth()
@Controller({ path: "tenant/files", version: "1" })
export class FilesController {
  constructor(private readonly files: FilesService) {}

  private tenant(p: Principal) {
    if (!p.tenant) throw new AppException("TENANT_REQUIRED", "Select an institution first.");
    return p;
  }

  @AllowAuthenticated()
  @Post("upload-intents")
  createIntent(@CurrentPrincipal() p: Principal, @Body({ schema: uploadIntentSchema }) body: UploadIntentInput) {
    return this.files.createUploadIntent(this.tenant(p), body);
  }

  @AllowAuthenticated()
  @Post(":fileId/complete")
  @HttpCode(HttpStatus.OK)
  complete(@CurrentPrincipal() p: Principal, @Param("fileId", { schema: z.uuid() }) fileId: string) {
    return this.files.complete(this.tenant(p), fileId);
  }

  @AllowAuthenticated()
  @Get(":fileId/url")
  url(@CurrentPrincipal() p: Principal, @Param("fileId", { schema: z.uuid() }) fileId: string) {
    return this.files.downloadUrl(this.tenant(p), fileId);
  }
}
