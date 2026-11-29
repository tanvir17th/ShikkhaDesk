import { Injectable, Logger } from "@nestjs/common";

export interface OutboundMessage {
  to: string;
  template: "password-reset" | "member-invite";
  /** Variables for the template. Secret links are passed here, never logged. */
  variables: Record<string, string>;
}

/** Port for email/SMS delivery (SRS 6.3). Provider adapters arrive with the Communication module. */
export abstract class NotificationPort {
  abstract send(message: OutboundMessage): Promise<void>;
}

/**
 * Development/test adapter: keeps messages in memory so tests (and a future dev mailbox
 * page) can read them. Logs only the template and a masked recipient — never the token.
 */
@Injectable()
export class InMemoryOutbox extends NotificationPort {
  private readonly logger = new Logger("Outbox");
  readonly sent: OutboundMessage[] = [];

  async send(message: OutboundMessage) {
    this.sent.push(message);
    const masked = message.to.replace(/^(.).*(@.*|.{2})$/, "$1***$2");
    this.logger.log(`queued ${message.template} → ${masked}`);
  }

  lastTo(to: string) {
    return [...this.sent].reverse().find((m) => m.to === to);
  }
}
