import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { AbsenceAlertsService } from "./absence-alerts.service.js";
import { AnnouncementDeliveryService } from "./announcement-delivery.service.js";
import { NotificationChannels } from "./channels.js";
import { CommunicationController } from "./communication.controller.js";
import { CommunicationService } from "./communication.service.js";
import { DeliveryService } from "./delivery.service.js";
import { NotificationJobs } from "./notification-jobs.js";
import { NotificationsService } from "./notifications.service.js";
import { PushDevicesController, PushDevicesService } from "./push-devices.js";
import { TenantSettingsController, TenantSettingsService } from "./tenant-settings.js";

@Module({
  imports: [IdentityModule],
  controllers: [CommunicationController, TenantSettingsController, PushDevicesController],
  providers: [
    CommunicationService, NotificationsService, NotificationChannels, DeliveryService,
    AbsenceAlertsService, AnnouncementDeliveryService, NotificationJobs, TenantSettingsService, PushDevicesService,
  ],
  exports: [NotificationsService, AbsenceAlertsService, AnnouncementDeliveryService, TenantSettingsService, NotificationChannels, DeliveryService],
})
export class CommunicationModule {}
