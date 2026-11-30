/**
 * Payment gateway port (adapter pattern, FR-064 / BR-009).
 *
 * Rules every adapter must follow:
 *  1. The browser redirect back from the gateway NEVER confirms a payment.
 *  2. A webhook is trusted only after its signature verifies AND a server-to-server
 *     `verify()` call returns the same transaction, amount and currency.
 *  3. Webhooks are idempotent: the same provider transaction is credited at most once
 *     (also enforced by UNIQUE(tenant, provider, provider_txn_id)).
 */
export interface CheckoutSession {
  /** Where the payer's browser goes next. */
  redirectUrl: string;
}

export interface VerifiedTransaction {
  providerTxnId: string;
  merchantRef: string;
  status: "SUCCESS" | "FAILED" | "PENDING";
  amountMinor: bigint;
  currency: string;
}

export interface WebhookEvent {
  merchantRef: string;
  providerTxnId: string;
  status: "SUCCESS" | "FAILED";
  amountMinor: bigint;
  currency: string;
}

export interface PaymentGateway {
  readonly provider: string;
  createCheckout(input: { merchantRef: string; amountMinor: bigint; currency: string; description: string; returnUrl: string }): Promise<CheckoutSession>;
  /** Signature check over the webhook payload (constant-time). */
  verifyWebhookSignature(event: WebhookEvent, signature: string | undefined): boolean;
  /** Server-to-server lookup — the source of truth, never the webhook body alone. */
  verifyTransaction(providerTxnId: string): Promise<VerifiedTransaction | null>;
}

export const PAYMENT_GATEWAYS = Symbol("PAYMENT_GATEWAYS");
