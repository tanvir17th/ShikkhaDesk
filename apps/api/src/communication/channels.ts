import { randomUUID } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { normalizeBdPhone } from "@shikkhadesk/shared";
import { ENV, type Env } from "../config/env.js";

/**
 * FR-072 / SRS 6.3 / §13 — provider-agnostic outbound channels.
 *
 * Every channel is a `NotificationChannelAdapter`: it normalises the destination (SMS: any BD
 * mobile format → +880 E.164; push: the device token) and sends. Real providers implement the
 * same interface and are picked by env:
 *   SMS   → Twilio, SSL Wireless, BulkSMSBD, Infobip …          (SMS_PROVIDER)
 *   EMAIL → SES, Postmark, SMTP …                              (EMAIL_PROVIDER)
 *   PUSH  → FCM (Android + web), APNs (iOS)                    (PUSH_PROVIDER)
 * The bundled "mock" sandbox drivers send nothing: they log a MASKED destination and record the
 * message in memory (tests read it), so the full delivery pipeline runs in dev and CI.
 */
export type ChannelKind = "SMS" | "EMAIL" | "PUSH";

export interface ChannelMessage {
  /** Normalised destination (E.164 phone, e-mail, or push token). */
  to: string;
  title: string;
  text: string;
  /** In-app path for push taps / e-mail buttons (never sensitive data). */
  link?: string | null;
}

export interface NotificationChannelAdapter {
  readonly channel: ChannelKind;
  readonly provider: string;
  /** Destination in the provider's canonical form, or null when it can't receive this channel. */
  normalize(raw: string): string | null;
  send(message: ChannelMessage): Promise<{ providerMessageId: string }>;
}

/** +8801711000101 → +88*****101 ; someone@example.com → so*****@example.com ; tokens → …last 6. */
export function maskDestination(to: string) {
  const at = to.indexOf("@");
  if (at > 0) return `${to.slice(0, Math.min(2, at))}*****${to.slice(at)}`;
  if (/^\+?\d+$/.test(to)) return to.length <= 6 ? "*****" : `${to.slice(0, 3)}*****${to.slice(-3)}`;
  return `token…${to.slice(-6)}`;
}

/** Shared state of the sandbox drivers — tests inspect `sent` and force failures via `failFor`. */
export const SandboxChannels = {
  sent: [] as { channel: ChannelKind; to: string; title: string; text: string; link?: string | null }[],
  /** Normalised destinations that the sandbox rejects (to exercise FAILED + retry). */
  failFor: new Set<string>(),
};

class SandboxAdapter implements NotificationChannelAdapter {
  private readonly logger: Logger;
  constructor(
    readonly channel: ChannelKind,
    readonly provider: string,
    readonly normalize: (raw: string) => string | null,
  ) {
    this.logger = new Logger(provider);
  }
  async send(m: ChannelMessage) {
    if (SandboxChannels.failFor.has(m.to)) throw new Error("sandbox: destination rejected by provider");
    SandboxChannels.sent.push({ channel: this.channel, ...m });
    this.logger.debug(`→ ${maskDestination(m.to)} (${m.text.length} chars)`);
    return { providerMessageId: `${this.provider}-${randomUUID()}` };
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Injectable()
export class NotificationChannels {
  private readonly adapters = new Map<ChannelKind, NotificationChannelAdapter>();

  constructor(@Inject(ENV) env: Env) {
    if (env.SMS_PROVIDER === "mock") this.adapters.set("SMS", new SandboxAdapter("SMS", "sandbox-sms", normalizeBdPhone));
    if (env.EMAIL_PROVIDER === "mock") this.adapters.set("EMAIL", new SandboxAdapter("EMAIL", "sandbox-email", (v) => (EMAIL.test(v.trim()) ? v.trim().toLowerCase() : null)));
    if (env.PUSH_PROVIDER === "mock") this.adapters.set("PUSH", new SandboxAdapter("PUSH", "sandbox-push", (v) => (v.trim().length >= 16 ? v.trim() : null)));
  }

  /** null = channel disabled in this environment (attempts are logged as SKIPPED). */
  get(channel: ChannelKind) {
    return this.adapters.get(channel) ?? null;
  }
}
