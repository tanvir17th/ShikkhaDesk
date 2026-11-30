import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Inject, Param, Post, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { gatewayWebhookSchema } from "@shikkhadesk/shared";
import type { Response } from "express";
import { z } from "zod";
import { Public } from "../authz/decorators.js";
import { AppException } from "../common/app-exception.js";
import { minorToDecimalString } from "@shikkhadesk/shared";
import { ENV, type Env } from "../config/env.js";
import { SandboxGateway } from "./gateway/sandbox.gateway.js";
import { PaymentsService } from "./payments.service.js";

const code = z.string().trim().regex(/^[A-Za-z0-9]{10,16}$/);
const PUBLIC_LIMIT = { default: { limit: 20, ttl: 60_000 } };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Unauthenticated endpoints: receipt verification (FR-066) and gateway callbacks (BR-009). */
@ApiTags("public")
@Controller({ path: "public", version: "1" })
export class PublicFinanceController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly sandbox: SandboxGateway,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Public()
  @Throttle(PUBLIC_LIMIT)
  @Get("receipts/:code")
  verify(@Param("code", { schema: code }) c: string) {
    return this.payments.verifyReceipt(c);
  }

  /** Provider → us. Signature + server-side verify; replays are acknowledged and ignored. */
  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post("gateway/:provider/webhook")
  @HttpCode(HttpStatus.OK)
  webhook(
    @Param("provider", { schema: z.string().regex(/^[a-z0-9-]{2,30}$/) }) provider: string,
    @Body({ schema: gatewayWebhookSchema }) body: z.infer<typeof gatewayWebhookSchema>,
    @Headers("x-gateway-signature") signature: string | undefined,
  ) {
    return this.payments.handleWebhook(provider, body, signature);
  }

  // ── Sandbox hosted checkout (dev/test only) ─────────────────────────────────
  private sandboxOnly() {
    if (this.env.NODE_ENV === "production") throw new AppException("NOT_FOUND", "Not found.");
  }

  @Public()
  @Get("gateway/sandbox/checkout/:ref")
  checkoutPage(@Param("ref", { schema: z.uuid() }) ref: string, @Res() res: Response) {
    this.sandboxOnly();
    const c = this.sandbox.checkout(ref);
    if (!c) {
      res.status(404).type("html").send("<!doctype html><meta charset=utf-8><title>Sandbox</title><p>This checkout has expired or was already completed.</p>");
      return;
    }
    const base = `/api/v1/public/gateway/sandbox/checkout/${ref}`;
    // The form POST ends in a redirect back to the web app; CSP form-action also governs that redirect.
    res.setHeader(
      "content-security-policy",
      `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${new URL(this.env.PUBLIC_APP_URL).origin}; base-uri 'none'; frame-ancestors 'none'`,
    );
    res.type("html").send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sandbox payment</title>
<body style="font-family:system-ui,sans-serif;background:#f4f6f8;display:grid;place-items:center;min-height:100vh;margin:0">
<main style="background:#fff;border:1px solid #dde3ea;border-radius:12px;padding:28px;max-width:360px;width:100%">
<p style="margin:0;color:#b45309;font-size:12px;font-weight:600;letter-spacing:.04em">SANDBOX — NO REAL MONEY</p>
<h1 style="font-size:20px;margin:8px 0 4px">Pay ৳${esc(minorToDecimalString(c.amountMinor))}</h1>
<p style="margin:0 0 20px;color:#4b5563">${esc(c.description)}</p>
<form method="post" action="${base}/pay"><button style="width:100%;padding:10px;border:0;border-radius:8px;background:#005a9c;color:#fff;font-weight:600">Approve payment</button></form>
<form method="post" action="${base}/fail" style="margin-top:8px"><button style="width:100%;padding:10px;border:1px solid #dde3ea;border-radius:8px;background:#fff">Decline</button></form>
</main></body></html>`);
  }

  @Public()
  @Post("gateway/sandbox/checkout/:ref/:outcome")
  async complete(@Param("ref", { schema: z.uuid() }) ref: string, @Param("outcome", { schema: z.enum(["pay", "fail"]) }) outcome: "pay" | "fail", @Res() res: Response) {
    this.sandboxOnly();
    const done = this.sandbox.complete(ref, outcome === "pay" ? "SUCCESS" : "FAILED");
    if (!done) throw new AppException("NOT_FOUND", "Checkout not found.");
    // The provider delivers the signed webhook server-to-server; the browser only gets a redirect,
    // and that redirect by itself confirms nothing.
    try {
      await this.payments.handleWebhook("sandbox", done.event, done.signature);
    } catch {
      /* the return page shows whatever status the ledger actually has */
    }
    res.redirect(303, done.returnUrl);
  }
}
