import { fromDate } from "./dates.js";

type Decimalish = { toNumber(): number };
const isDecimal = (v: unknown): v is Decimalish => typeof v === "object" && v !== null && typeof (v as Decimalish).toNumber === "function";

/** DATE columns we expose as YYYY-MM-DD (timestamps stay full ISO). */
const DATE_KEYS = new Set([
  "startDate", "endDate", "effectiveFrom", "effectiveTo", "dateOfBirth", "admissionDate",
  "joinDate", "enrolledOn", "endedOn", "effectiveDate", "issueDate", "dueDate", "receivedOn", "reversedOn", "expiresAt",
]);

/** JSON-safe output: Decimal → number, BigInt → string, DATE → YYYY-MM-DD. */
export function serialize<T>(value: T): unknown {
  if (Array.isArray(value)) return value.map(serialize);
  if (isDecimal(value)) return value.toNumber();
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, v instanceof Date && DATE_KEYS.has(k) ? fromDate(v) : serialize(v)]),
    );
  }
  return value;
}
