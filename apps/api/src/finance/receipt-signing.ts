import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

/** No 0/O/1/I — easy to read aloud and type from a printed receipt. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newVerificationCode(length = 12) {
  let s = "";
  for (let i = 0; i < length; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

export interface ReceiptFacts {
  tenantId: string;
  receiptNumber: string;
  paymentNumber: string;
  amountMinor: bigint;
  receivedOn: string;
  verificationCode: string;
}

/** Tamper evidence: any change to the printed facts in the database breaks the signature. */
export function signReceipt(secret: string, f: ReceiptFacts) {
  return createHmac("sha256", secret)
    .update([f.tenantId, f.receiptNumber, f.paymentNumber, f.amountMinor.toString(), f.receivedOn, f.verificationCode].join("|"))
    .digest("hex");
}

export function receiptSignatureValid(secret: string, f: ReceiptFacts, signature: string) {
  const expected = Buffer.from(signReceipt(secret, f), "hex");
  const got = Buffer.from(signature, "hex");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** "Ayesha Siddika Rahman" → "Ayesha S. R." — enough to recognise, not to identify. */
export function maskName(full: string) {
  const [first, ...rest] = full.trim().split(/\s+/);
  return [first, ...rest.map((w) => `${w[0]!.toUpperCase()}.`)].join(" ");
}
