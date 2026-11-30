import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { announcementSchema, markNotificationsSchema, notificationListQuerySchema, type AnnouncementInput } from "@shikkhadesk/shared";
import { z } from "zod";
import { AllowAuthenticated, CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { CommunicationService } from "./communication.service.js";

/** Reading is open to every member (filtered by audience); publishing needs communication.send. */
@ApiTags("communication")
@ApiBearerAuth()
@Controller({ path: "tenant", version: "1" })
export class CommunicationController {
  constructor(private readonly comms: CommunicationService) {}

  @Get("announcements")
  @AllowAuthenticated()
  list(@CurrentPrincipal() p: Principal) {
    return this.comms.list(p);
  }

  @Get("announcements/:id")
  @AllowAuthenticated()
  get(@CurrentPrincipal() p: Principal, @Param("id", { schema: z.uuid() }) id: string) {
    return this.comms.get(p, id);
  }

  @Post("announcements")
  @RequirePermissions("communication.send")
  publish(@CurrentPrincipal() p: Principal, @Body({ schema: announcementSchema }) body: AnnouncementInput) {
    return this.comms.publish(p, body);
  }

  @Get("notifications")
  @AllowAuthenticated()
  notifications(@CurrentPrincipal() p: Principal, @Query({ schema: notificationListQuerySchema }) q: z.infer<typeof notificationListQuerySchema>) {
    return this.comms.notificationsFor(p, q.unread ?? false, q.limit);
  }

  @Post("notifications/read")
  @AllowAuthenticated()
  @HttpCode(HttpStatus.OK)
  read(@CurrentPrincipal() p: Principal, @Body({ schema: markNotificationsSchema }) body: z.infer<typeof markNotificationsSchema>) {
    return this.comms.markRead(p, body);
  }
}
