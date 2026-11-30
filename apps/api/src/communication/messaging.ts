import { randomUUID } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { ENV, type Env } from "../config/env.js";

/**
 * Provider-abstracted outbound messaging (SRS 11.4). Real adapters (an SMS gateway such as
 * SSL Wireless / BulkSMSBD, or SES / SMTP for email) implement the same interface and are
 * selected by SMS_PROVIDER / EMAIL_PROVIDER. The mock adapters only log — with the number
 * masked — and are what dev, CI and tests use.
 */
export interface OutboundMessage {
  to: string;
  subject?: string;
  text: string;
}
export interface SendResult {
  providerMessageId: string;
}
export interface MessageProvider {
  readonly name: string;
  send(m: OutboundMessage): Promise<SendResult>;
}

/** 01711000101 → 017*****101 ; someone@example.com → so*****@example.com */
export function maskDestination(to: string) {
  const at = to.indexOf("@");
  if (at > 0) return `${to.slice(0, Math.min(2, at))}*****${to.slice(at)}`;
  return to.length <= 6 ? "*****" : `${to.slice(0, 3)}*****${to.slice(-3)}`;
}

class MockProvider implements MessageProvider {
  private readonly logger: Logger;
  /** Test hook: destinations listed here fail, to exercise retry + FAILED logging. */
  static failFor = new Set<string>();
  static sent: { channel: string; to: string; text: string }[] = [];
  constructor(
    readonly name: string,
    private readonly channel: "sms" | "email",
  ) {
    this.logger = new Logger(`${name}`);
  }
  async send(m: OutboundMessage): Promise<SendResult> {
    if (MockProvider.failFor.has(m.to)) throw new Error("mock provider: destination rejected");
    MockProvider.sent.push({ channel: this.channel, to: m.to, text: m.text });
    this.logger.debug(`→ ${maskDestination(m.to)} (${m.text.length} chars)`);
    return { providerMessageId: `mock-${randomUUID()}` };
  }
}
export const MockMessaging = MockProvider;

@Injectable()
export class Messaging {
  readonly sms: MessageProvider | null;
  readonly email: MessageProvider | null;
  constructor(@Inject(ENV) env: Env) {
    this.sms = env.SMS_PROVIDER === "mock" ? new MockProvider("mock-sms", "sms") : null;
    this.email = env.EMAIL_PROVIDER === "mock" ? new MockProvider("mock-email", "email") : null;
  }
}
