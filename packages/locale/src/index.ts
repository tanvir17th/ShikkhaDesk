/**
 * ShikkhaDesk formatting rules (approved Phase 1):
 *  - Digits: per-tenant setting. Default: Latin digits in "data" contexts
 *    (tables, ledgers, mark sheets) and Bangla digits in "text" contexts
 *    (running text, dates, formal notices) when the UI language is Bangla.
 *    English UI always uses Latin digits.
 *  - Grouping: lakh/crore (12,50,000) by default for BD tenants, in both languages.
 *  - Money: always integer minor units (paisa) — never binary floats (SRS 7.2).
 *  - Dates: rendered in the institution timezone (BR-013); instants stored in UTC.
 */

export type UiLocale = "en" | "bn";
export type DigitSystem = "latn" | "beng";
export type Grouping = "lakh" | "international";
/** data = grids, ledgers, mark sheets. text = prose, dates, notices, transcripts. */
export type FormatContext = "data" | "text";

export interface CurrencyConfig {
  code: string; // ISO 4217, e.g. "BDT"
  symbol: string; // e.g. "৳"
  minorUnits: number; // 2 for BDT (paisa)
}

export interface TenantLocaleConfig {
  grouping: Grouping;
  digits: Record<FormatContext, DigitSystem>;
  currency: CurrencyConfig;
  timeZone: string;
}

export const BD_DEFAULTS: TenantLocaleConfig = {
  grouping: "lakh",
  digits: { data: "latn", text: "beng" },
  currency: { code: "BDT", symbol: "৳", minorUnits: 2 },
  timeZone: "Asia/Dhaka",
};

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

export function toBanglaDigits(s: string): string {
  return s.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]!);
}

export function createFormatter(locale: UiLocale, config: TenantLocaleConfig = BD_DEFAULTS) {
  const digitsFor = (ctx: FormatContext): DigitSystem =>
    locale === "en" ? "latn" : config.digits[ctx];
  // en-IN provides lakh/crore grouping; en-US provides 3-digit grouping.
  const groupingLocale = config.grouping === "lakh" ? "en-IN" : "en-US";

  const number = (
    value: number | bigint | string,
    ctx: FormatContext = "data",
    options: Intl.NumberFormatOptions = {},
  ) =>
    new Intl.NumberFormat(groupingLocale, {
      numberingSystem: digitsFor(ctx),
      ...options,
    }).format(value as Intl.StringNumericLiteral);

  /** Format an integer amount of minor units (e.g. paisa) without float conversion. */
  const money = (
    minor: number | bigint,
    ctx: FormatContext = "data",
    { showMinor = true }: { showMinor?: boolean } = {},
  ) => {
    const big = BigInt(minor);
    const neg = big < 0n;
    const abs = neg ? -big : big;
    const scale = 10n ** BigInt(config.currency.minorUnits);
    const major = abs / scale;
    const fraction = (abs % scale).toString().padStart(config.currency.minorUnits, "0");
    const decimal = showMinor && config.currency.minorUnits > 0 ? `${major}.${fraction}` : `${major}`;
    const formatted = number(decimal, ctx, {
      minimumFractionDigits: showMinor ? config.currency.minorUnits : 0,
      maximumFractionDigits: showMinor ? config.currency.minorUnits : 0,
    });
    return `${neg ? "−" : ""}${config.currency.symbol}${formatted}`;
  };

  const percent = (value: number, ctx: FormatContext = "data", fractionDigits = 1) =>
    number(value, ctx, {
      style: "percent",
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    });

  const date = (
    value: Date | string | number,
    ctx: FormatContext = "text",
    options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" },
  ) =>
    new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en-GB", {
      timeZone: config.timeZone,
      numberingSystem: digitsFor(ctx),
      ...options,
    }).format(new Date(value));

  return { locale, config, digitsFor, number, money, percent, date };
}

export type Formatter = ReturnType<typeof createFormatter>;
