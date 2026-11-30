import { Injectable, Logger } from "@nestjs/common";
import type { Job } from "bullmq";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { JobQueue } from "../jobs/job-queue.service.js";
import { DeliveryService, type OutboundMessage } from "./delivery.service.js";
import { TenantSettingsService } from "./tenant-settings.js";

export interface AnnouncementJob {
  tenantId: string;
  announcementId: string;
  /** The audience resolved at publish time (same people who got the in-app notification). */
  recipients: string[];
}

const KIND = "announcement";

/**
 * FR-072 — announcements beyond the in-app bell. After a notice commits, one job fans it out:
 *   SMS  (tenant policy `smsAnnouncements`, opt-in: costs money) to each recipient's mobile;
 *   PUSH (tenant policy `pushNotifications`) to each recipient's registered devices.
 * Privacy (FR-074): SMS / push carry only the school name and the notice TITLE — the body stays
 * behind sign-in. Recipients are exactly the announcement's audience.
 */
@Injectable()
export class AnnouncementDeliveryService {
  private readonly logger = new Logger("AnnouncementDelivery");

  constructor(
    private readonly db: TenantDb,
    private readonly jobs: JobQueue,
    private readonly delivery: DeliveryService,
  ) {}

  /** After commit. Never throws: publishing must not fail because of SMS / push. */
  async enqueue(data: AnnouncementJob) {
    if (!data.recipients.length) return false;
    try {
      await this.jobs.add("notifications", "announcement-delivery", data, { jobId: `announcement-${data.announcementId}` });
      return true;
    } catch (e) {
      this.logger.error(`could not enqueue delivery for announcement ${data.announcementId}: ${(e as Error).message}`);
      return false;
    }
  }

  async process(data: AnnouncementJob, job?: Job) {
    const outbound = await this.db.runAsSystem(data.tenantId, (tx) => this.plan(tx, data));
    if (!outbound) return { skipped: true };
    const failed = await this.delivery.sendAll(data.tenantId, outbound);
    if (failed && (job?.attemptsMade ?? 0) + 1 < (job?.opts.attempts ?? 1)) throw new Error(`${failed} delivery attempt(s) failed`);
    return { messages: outbound.length, failed };
  }

  private async plan(tx: AppTx, { tenantId, announcementId, recipients }: AnnouncementJob): Promise<OutboundMessage[] | null> {
    const policy = await TenantSettingsService.read(tx, tenantId);
    if (!policy.smsAnnouncements && !policy.pushNotifications) return null;
    const a = await tx.announcement.findUnique({ where: { id: announcementId }, select: { id: true, title: true, institution: { select: { name: true, nameBn: true } } } });
    if (!a) return null;
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { defaultLocale: true } });
    const bn = tenant?.defaultLocale !== "en";
    const school = bn && a.institution.nameBn ? a.institution.nameBn : a.institution.name;
    const text = bn ? `${school}: নতুন নোটিশ — ${a.title}। পড়তে ShikkhaDesk খুলুন।` : `${school}: new notice — ${a.title}. Open ShikkhaDesk to read it.`;
    const link = `/notices/${a.id}`;
    // Only users who are still ACTIVE members of this tenant.
    const users = await tx.user.findMany({ where: { id: { in: recipients }, memberships: { some: { tenantId, status: "ACTIVE" } } }, select: { id: true, phone: true } });
    const outbound: OutboundMessage[] = [];
    for (const u of users) {
      const base = { tenantId, kind: KIND, userId: u.id, title: a.title, text, link };
      if (policy.smsAnnouncements) {
        const o = await this.delivery.plan(tx, { ...base, dedupeKey: `announcement:${a.id}:${u.id}`, channel: "SMS", rawTo: u.phone });
        if (o) outbound.push(o);
      }
      if (policy.pushNotifications) {
        for (const d of await tx.pushDevice.findMany({ where: { userId: u.id, revokedAt: null }, select: { id: true, token: true } })) {
          const o = await this.delivery.plan(tx, { ...base, dedupeKey: `announcement:${a.id}:${u.id}:${d.id}`, channel: "PUSH", rawTo: d.token, text: school });
          if (o) outbound.push(o);
        }
      }
    }
    return outbound;
  }
}
