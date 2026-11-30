import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { CommunicationController } from "./communication.controller.js";
import { CommunicationService } from "./communication.service.js";
import { NotificationsService } from "./notifications.service.js";

@Module({ imports: [IdentityModule], controllers: [CommunicationController], providers: [CommunicationService, NotificationsService], exports: [NotificationsService] })
export class CommunicationModule {}
