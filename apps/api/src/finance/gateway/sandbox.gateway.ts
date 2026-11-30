import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";
import type { CheckoutSession, PaymentGateway, VerifiedTransaction, WebhookEvent } from "./payment-gateway.js";

interface SandboxCheckout {
  merchantRef: string;
  amountMinor: bigint;
  currency: string;
  description: string;
  returnUrl: string;
}

/**
 * Development/test gateway that behaves like a real one: hosted checkout page,
 * HMAC-signed webhooks and a server-side verify API. State is in memory (one API
 * instance); real adapters (bKash, Nagad, SSLCommerz…) implement the same port.
 */
@Injectable()
export class SandboxGateway implements PaymentGateway {
  readonly provider = "sandbox";
  private readonly checkouts = new Map<string, SandboxCheckout>();
  private readonly transactions = new Map<string, VerifiedTransaction>();

  constructor(@Inject(ENV) private readonly env: Env) {}

  static canonical(e: WebhookEvent) {
    return [e.merchantRef, e.providerTxnId, e.status, e.amountMinor.toString(), e.currency].join("|");
  }

  sign(e: WebhookEvent) {
    return createHmac("sha256", this.env.GATEWAY_SANDBOX_SECRET).update(SandboxGateway.canonical(e)).digest("hex");
  }

  async createCheckout(input: SandboxCheckout): Promise<CheckoutSession> {
    this.checkouts.set(input.merchantRef, input);
    return { redirectUrl: `${this.env.PUBLIC_API_URL}/api/v1/public/gateway/sandbox/checkout/${input.merchantRef}` };
  }

  checkout(merchantRef: string) {
    return this.checkouts.get(merchantRef) ?? null;
  }

  /** The payer "pays" on the hosted page: the gateway records a transaction and emits a signed webhook. */
  complete(merchantRef: string, outcome: "SUCCESS" | "FAILED"): { event: WebhookEvent; signature: string; returnUrl: string } | null {
    const c = this.checkouts.get(merchantRef);
    if (!c) return null;
    this.checkouts.delete(merchantRef);
    const providerTxnId = `SBX${randomBytes(8).toString("hex").toUpperCase()}`;
    const event: WebhookEvent = { merchantRef, providerTxnId, status: outcome, amountMinor: c.amountMinor, currency: c.currency };
    this.transactions.set(providerTxnId, { ...event });
    return { event, signature: this.sign(event), returnUrl: c.returnUrl };
  }

  verifyWebhookSignature(event: WebhookEvent, signature: string | undefined): boolean {
    if (!signature || !/^[0-9a-f]{64}$/.test(signature)) return false;
    return timingSafeEqual(Buffer.from(this.sign(event), "hex"), Buffer.from(signature, "hex"));
  }

  async verifyTransaction(providerTxnId: string): Promise<VerifiedTransaction | null> {
    return this.transactions.get(providerTxnId) ?? null;
  }
}
