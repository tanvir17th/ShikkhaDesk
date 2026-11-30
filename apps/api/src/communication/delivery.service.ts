import { Injectable } from "@nestjs/common";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { maskDestination, NotificationChannels, type ChannelKind } from "./channels.js";

export interface OutboundMessage {
  attemptId: string;
  channel: ChannelKind;
  to: string;
  title: string;
  text: string;
  link?: string | null;
}

/**
 * The delivery log + send loop shared by every outbound notification (absence alerts,
 * announcements …). One `delivery_attempts` row per (event, recipient, channel):
 *   SENT     delivered to the provider (providerMessageId kept)
 *   FAILED   provider error (lastError) — retried by the job, alone
 *   SKIPPED  nothing to send to (no / invalid destination, channel disabled, policy off)
 * Rows hold a MASKED destination only — never the message text (FR-074).
 */
@Injectable()
export class DeliveryService {
  constructor(
    private readonly db: TenantDb,
    readonly channels: NotificationChannels,
  ) {}

  /**
   * Plan one message inside the planning transaction. Returns what THIS run must send, or null
   * when the destination is unusable (logged SKIPPED) or the message was already handled.
   */
  async plan(
    tx: AppTx,
    a: { tenantId: string; dedupeKey: string; kind: string; channel: ChannelKind; userId: string | null; rawTo: string | null | undefined; title: string; text: string; link?: string | null },
  ): Promise<OutboundMessage | null> {
    const adapter = this.channels.get(a.channel);
    const to = a.rawTo && adapter ? adapter.normalize(a.rawTo) : null;
    const reason = !adapter ? `${a.channel} channel disabled` : !a.rawTo ? "no destination" : !to ? "destination not valid for this channel" : null;
    if (reason) {
      await this.record(tx, a, adapter?.provider ?? "disabled", a.rawTo ? maskDestination(a.rawTo) : null, "SKIPPED", reason);
      return null;
    }
    const id = await this.claim(tx, a, adapter!.provider, maskDestination(to!));
    return id ? { attemptId: id, channel: a.channel, to: to!, title: a.title, text: a.text, link: a.link ?? null } : null;
  }

  /** Log a non-sending outcome (in-app delivery, skipped) — first write wins. */
  async record(
    tx: AppTx,
    a: { tenantId: string; dedupeKey: string; kind: string; channel: ChannelKind | "IN_APP"; userId: string | null },
    provider: string,
    masked: string | null,
    status: "SENT" | "SKIPPED",
    reason?: string,
  ) {
    await tx.deliveryAttempt.createMany({
      data: [{ tenantId: a.tenantId, dedupeKey: a.dedupeKey, channel: a.channel, kind: a.kind, provider, recipientUserId: a.userId, recipientMasked: masked, status, attempts: status === "SENT" ? 1 : 0, lastError: reason ?? null }],
      skipDuplicates: true,
    });
  }

  /**
   * Claims (tenant, key, channel) for this run: new rows, FAILED rows and PENDING rows stalled
   * for > 2 min. A conditional UPDATE, so concurrent runs (BullMQ retry + manual re-run) never
   * both send. SENT / SKIPPED rows are final.
   */
  private async claim(tx: AppTx, a: { tenantId: string; dedupeKey: string; kind: string; channel: ChannelKind; userId: string | null }, provider: string, masked: string) {
    const created = await tx.deliveryAttempt.createMany({
      data: [{ tenantId: a.tenantId, dedupeKey: a.dedupeKey, channel: a.channel, kind: a.kind, provider, recipientUserId: a.userId, recipientMasked: masked, status: "PENDING", attempts: 0 }],
      skipDuplicates: true,
    });
    if (!created.count) {
      const claimed = await tx.deliveryAttempt.updateMany({
        where: { tenantId: a.tenantId, dedupeKey: a.dedupeKey, channel: a.channel, OR: [{ status: "FAILED" }, { status: "PENDING", updatedAt: { lt: new Date(Date.now() - 120_000) } }] },
        data: { status: "PENDING" },
      });
      if (!claimed.count) return null;
    }
    const row = await tx.deliveryAttempt.findUniqueOrThrow({ where: { tenantId_dedupeKey_channel: { tenantId: a.tenantId, dedupeKey: a.dedupeKey, channel: a.channel } }, select: { id: true } });
    return row.id;
  }

  /** Send outside any transaction; record each outcome. Returns how many failed. */
  async sendAll(tenantId: string, outbound: OutboundMessage[]) {
    let failed = 0;
    for (const o of outbound) {
      const adapter = this.channels.get(o.channel);
      try {
        if (!adapter) throw new Error(`${o.channel} channel disabled`);
        const r = await adapter.send({ to: o.to, title: o.title, text: o.text, link: o.link });
        await this.db.runAsSystem(tenantId, (tx) =>
          tx.deliveryAttempt.update({ where: { id: o.attemptId }, data: { status: "SENT", attempts: { increment: 1 }, providerMessageId: r.providerMessageId, lastError: null } }),
        );
      } catch (e) {
        failed++;
        await this.db.runAsSystem(tenantId, (tx) =>
          tx.deliveryAttempt.update({ where: { id: o.attemptId }, data: { status: "FAILED", attempts: { increment: 1 }, lastError: (e as Error).message.slice(0, 500) } }),
        );
      }
    }
    return failed;
  }
}
