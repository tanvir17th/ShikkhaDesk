import { CommunicationModule } from "../communication/communication.module.js";
import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { FeesService } from "./fees.service.js";
import { FinanceController } from "./finance.controller.js";
import { PAYMENT_GATEWAYS } from "./gateway/payment-gateway.js";
import { SandboxGateway } from "./gateway/sandbox.gateway.js";
import { PaymentsService } from "./payments.service.js";
import { PublicFinanceController } from "./public-finance.controller.js";

/** Student fees ledger (SRS 5.10). Add real gateway adapters to PAYMENT_GATEWAYS. */
@Module({
  imports: [IdentityModule, CommunicationModule],
  controllers: [FinanceController, PublicFinanceController],
  providers: [
    FeesService,
    PaymentsService,
    SandboxGateway,
    { provide: PAYMENT_GATEWAYS, useFactory: (sandbox: SandboxGateway) => [sandbox], inject: [SandboxGateway] },
  ],
  exports: [FeesService, PaymentsService],
})
export class FinanceModule {}
