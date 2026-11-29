/**
 * Colour math: sRGB <-> OKLCH, WCAG 2.1 contrast, gamut mapping.
 * Dependency-free so it can run in Next.js (server + client), NestJS and React Native.
 */

export interface Oklch {
  l: number; // 0..1
  c: number; // 0..~0.4
  h: number; // degrees
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export function normalizeHex(input: string): string | null {
  const m = input.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(m)) {
    return ("#" + [...m].map((ch) => ch + ch).join("")).toUpperCase();
  }
  if (/^[0-9a-f]{6}$/i.test(m)) return ("#" + m).toUpperCase();
  return null;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = normalizeHex(hex);
  if (!h) throw new Error(`Invalid hex colour: ${hex}`);
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => Math.round(clamp(v) * 255).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** WCAG 2.1 relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(toLinear) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.1 contrast ratio (1..21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export type WcagRating = "AAA" | "AA" | "AA Large" | "Fail";

/** Rating for text. For non-text UI (1.4.11) only the 3:1 threshold matters. */
export function wcagRating(ratio: number): WcagRating {
  if (ratio >= 7) return "AAA";
  if (ratio >= 4.5) return "AA";
  if (ratio >= 3) return "AA Large";
  return "Fail";
}

export function hexToOklch(hex: string): Oklch {
  const [r, g, b] = hexToRgb(hex).map(toLinear) as [number, number, number];
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const c = Math.sqrt(A * A + B * B);
  let h = (Math.atan2(B, A) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l: L, c, h };
}

function oklchToLinearRgb({ l, c, h }: Oklch): [number, number, number] {
  const hr = (h * Math.PI) / 180;
  const A = c * Math.cos(hr);
  const B = c * Math.sin(hr);
  const l_ = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m_ = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s_ = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

const inGamut = (rgb: number[]) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** OKLCH -> hex, reducing chroma (keeping hue + lightness) until it fits sRGB. */
export function oklchToHex(color: Oklch): string {
  let { c } = color;
  let rgb = oklchToLinearRgb({ ...color, c });
  while (!inGamut(rgb) && c > 0) {
    c = Math.max(0, c - 0.002);
    rgb = oklchToLinearRgb({ ...color, c });
  }
  return rgbToHex(rgb.map((v) => fromLinear(clamp(v))) as [number, number, number]);
}

/**
 * Move a colour's OKLCH lightness in `direction` until `test` passes.
 * Returns the original colour if it already passes.
 */
export function adjustLightnessUntil(
  hex: string,
  direction: "darker" | "lighter",
  test: (candidate: string) => boolean,
): { hex: string; adjusted: boolean } {
  if (test(hex)) return { hex: normalizeHex(hex)!, adjusted: false };
  const base = hexToOklch(hex);
  const step = direction === "darker" ? -0.005 : 0.005;
  for (let l = base.l + step; l > 0 && l < 1; l += step) {
    const candidate = oklchToHex({ ...base, l });
    if (test(candidate)) return { hex: candidate, adjusted: true };
  }
  return { hex: direction === "darker" ? "#000000" : "#FFFFFF", adjusted: true };
}
