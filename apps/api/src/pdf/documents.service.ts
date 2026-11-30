import { Global, Injectable, Module } from "@nestjs/common";
import type { Response } from "express";
import QRCode from "qrcode";
import { z } from "zod";
import type { AppTx } from "../database/prisma.factory.js";
import { FileStorageModule } from "../files/files.module.js";
import { ObjectStorage } from "../files/object-storage.service.js";
import { PdfRenderer } from "./pdf-renderer.service.js";
import { BASE_CSS, receiptHtml, reportHtml, transcriptHtml, type InstitutionHeader, type PdfLang, type ReceiptDoc, type ReportDoc, type TranscriptDoc } from "./templates.js";

/** `?lang=bn|en` on every PDF endpoint. */
export const pdfQuerySchema = z.object({ lang: z.enum(["en", "bn"]).default("en") });
export type PdfQuery = z.infer<typeof pdfQuerySchema>;

const LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const LOGO_MAX_BYTES = 1_000_000;

const stamp = (lang: PdfLang) =>
  `${lang === "bn" ? "প্রস্তুত" : "Generated"} ${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" }).format(new Date())} · ShikkhaDesk`;

/** Official documents rendered server-side (transcripts, receipts, reports). */
@Injectable()
export class DocumentsService {
  constructor(
    private readonly pdf: PdfRenderer,
    private readonly storage: ObjectStorage,
  ) {}

  /** Institution logo as a data: URI (the renderer never fetches anything). */
  async logo(tx: AppTx, fileId: string | null | undefined): Promise<string | null> {
    if (!fileId) return null;
    const f = await tx.fileAsset.findUnique({ where: { id: fileId }, select: { storageKey: true, contentType: true, status: true } });
    if (!f || f.status !== "AVAILABLE" || !LOGO_TYPES.has(f.contentType)) return null;
    const bytes = await this.storage.getBytes(f.storageKey, LOGO_MAX_BYTES).catch(() => null);
    return bytes ? `data:${f.contentType};base64,${Buffer.from(bytes).toString("base64")}` : null;
  }

  transcript(doc: TranscriptDoc, lang: PdfLang, logo: string | null) {
    return this.pdf.render(`${doc.student.studentNo} transcript`, transcriptHtml(doc, lang, logo), BASE_CSS, { footer: `${doc.student.studentNo} · ${stamp(lang)}` });
  }

  async receipt(doc: ReceiptDoc, lang: PdfLang, logo: string | null) {
    const qr = doc.receipt ? await QRCode.toString(doc.receipt.verifyUrl, { type: "svg", margin: 0, errorCorrectionLevel: "M" }) : "";
    return this.pdf.render(`Receipt ${doc.receipt?.number ?? doc.number}`, receiptHtml(doc, lang, logo, qr), BASE_CSS, { footer: `${doc.receipt?.number ?? doc.number} · ${stamp(lang)}` });
  }

  report(doc: ReportDoc, lang: PdfLang, inst: InstitutionHeader | null) {
    return this.pdf.render(doc.title, reportHtml(doc, lang, inst), BASE_CSS, { landscape: doc.columns.length > 7, footer: stamp(lang) });
  }
}

/** Download response: attachment, never cached by browsers or proxies. */
export function sendPdf(res: Response, pdf: Buffer, fileName: string) {
  res
    .status(200)
    .setHeader("content-type", "application/pdf")
    .setHeader("content-disposition", `attachment; filename="${fileName.replace(/[^\w.-]/g, "_")}"`)
    .setHeader("cache-control", "no-store")
    .setHeader("x-content-type-options", "nosniff")
    .send(pdf);
}

@Global()
@Module({ imports: [FileStorageModule], providers: [PdfRenderer, DocumentsService], exports: [PdfRenderer, DocumentsService] })
export class PdfModule {}
