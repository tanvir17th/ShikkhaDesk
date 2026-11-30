import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { DashboardService } from "./dashboard.service.js";
import { ReportsController } from "./reports.controller.js";
import { ReportsService } from "./reports.service.js";

@Module({ imports: [IdentityModule], controllers: [ReportsController], providers: [ReportsService, DashboardService] })
export class ReportsModule {}
