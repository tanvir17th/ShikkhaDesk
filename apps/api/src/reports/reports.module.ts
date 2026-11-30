import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { FileStorageModule } from "../files/files.module.js";
import { DashboardService } from "./dashboard.service.js";
import { ExportsService } from "./exports.service.js";
import { ReportsController } from "./reports.controller.js";
import { ReportsService } from "./reports.service.js";

@Module({ imports: [IdentityModule, FileStorageModule], controllers: [ReportsController], providers: [ReportsService, DashboardService, ExportsService] })
export class ReportsModule {}
