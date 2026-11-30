import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Inject, Injectable, Logger, type OnApplicationShutdown } from "@nestjs/common";
import { chromium, type Browser } from "playwright-core";
import { AppException } from "../common/app-exception.js";
import { ENV, type Env } from "../config/env.js";

const require = createRequire(import.meta.url);
const font = (spec: string) => readFileSync(require.resolve(spec)).toString("base64");

/**
 * Fonts are embedded (not fetched, not left to the host OS), so a PDF looks the same on a
 * laptop and in a slim container, and Bangla conjuncts are shaped by Chromium's HarfBuzz.
 */
let fontCss: string | null = null;
function fonts() {
  fontCss ??= [
    ["Noto Sans", "@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff2", 400],
    ["Noto Sans", "@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff2", 700],
    ["Noto Sans Bengali", "@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff2", 400],
    ["Noto Sans Bengali", "@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-700-normal.woff2", 700],
  ]
    .map(([family, spec, weight]) => `@font-face{font-family:"${family}";font-weight:${weight};font-style:normal;src:url(data:font/woff2;base64,${font(String(spec))}) format("woff2");}`)
    .join("\n");
  return fontCss;
}

export interface PdfOptions {
  landscape?: boolean;
  /** Small text in the page footer (left), e.g. "Generated 2026-12-01 by …". Page x / y is added. */
  footer?: string;
}

const MAX_CONCURRENT = 3;
const RENDER_TIMEOUT_MS = 45_000;

/**
 * Server-side PDF generation (FR-060, FR-066, FR-081) with headless Chromium.
 *
 * Templates are plain HTML strings built from ESCAPED data. The page runs with JavaScript
 * disabled and every network request blocked, so template content can never fetch or
 * execute anything. One browser is shared; each render gets a fresh, isolated context.
 */
@Injectable()
export class PdfRenderer implements OnApplicationShutdown {
  private readonly logger = new Logger("PdfRenderer");
  private browser: Promise<Browser> | null = null;
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(@Inject(ENV) private readonly env: Env) {}

  private launch() {
    this.browser ??= chromium
      .launch({ headless: true, executablePath: this.env.PDF_CHROMIUM_PATH, args: ["--disable-dev-shm-usage", "--font-render-hinting=none"] })
      .then((b) => {
        b.on("disconnected", () => (this.browser = null));
        return b;
      })
      .catch((e: Error) => {
        this.browser = null;
        this.logger.error(`could not start Chromium for PDFs: ${e.message}`);
        throw new AppException("SERVICE_UNAVAILABLE", "PDF generation is temporarily unavailable. Please try again shortly.");
      });
    return this.browser;
  }

  private async slot() {
    if (this.active >= MAX_CONCURRENT) await new Promise<void>((r) => this.waiting.push(r));
    this.active++;
  }
  private release() {
    this.active--;
    this.waiting.shift()?.();
  }

  /** `body` is trusted template output (already escaped); `css` is template CSS. */
  async render(title: string, body: string, css: string, opts: PdfOptions = {}): Promise<Buffer> {
    await this.slot();
    const browser = await this.launch().catch((e) => {
      this.release();
      throw e;
    });
    const context = await browser.newContext({ javaScriptEnabled: false, offline: true });
    try {
      await context.route("**/*", (route) => (route.request().url().startsWith("data:") ? route.continue() : route.abort()));
      const page = await context.newPage();
      page.setDefaultTimeout(RENDER_TIMEOUT_MS);
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${fonts()}\n${css}</style></head><body>${body}</body></html>`;
      await page.setContent(html, { waitUntil: "load" });
      await page.evaluate("document.fonts.ready").catch(() => undefined);
      const footer = `<div style="font-family:'Noto Sans','Noto Sans Bengali',sans-serif;font-size:7.5px;color:#666;width:100%;padding:0 12mm;display:flex;justify-content:space-between">
        <span>${escapeHtml(opts.footer ?? "")}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;
      return await page.pdf({
        format: "A4",
        landscape: opts.landscape ?? false,
        printBackground: true,
        displayHeaderFooter: true,
        headerTemplate: "<span></span>",
        footerTemplate: footer,
        margin: { top: "12mm", bottom: "14mm", left: "12mm", right: "12mm" },
        tagged: true,
      });
    } finally {
      await context.close().catch(() => undefined);
      this.release();
    }
  }

  async onApplicationShutdown() {
    const b = this.browser;
    this.browser = null;
    if (b) await (await b.catch(() => null))?.close().catch(() => undefined);
  }
}

export function escapeHtml(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
