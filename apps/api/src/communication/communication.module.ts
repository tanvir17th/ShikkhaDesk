import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { AbsenceAlertsService } from "./absence-alerts.service.js";
import { CommunicationController } from "./communication.controller.js";
import { CommunicationService } from "./communication.service.js";
import { Messaging } from "./messaging.js";
import { NotificationsService } from "./notifications.service.js";
import { TenantSettingsController, TenantSettingsService } from "./tenant-settings.js";

@Module({
  imports: [IdentityModule],
  controllers: [CommunicationController, TenantSettingsController],
  providers: [CommunicationService, NotificationsService, Messaging, AbsenceAlertsService, TenantSettingsService],
  exports: [NotificationsService, AbsenceAlertsService, TenantSettingsService],
})
export class CommunicationModule {}
