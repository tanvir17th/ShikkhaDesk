import { z } from "zod";

/** Per-purpose upload rules (NFR-022): type allow-list + size limit, enforced server-side. */
export const FILE_PURPOSES = {
  INSTITUTION_LOGO: { maxBytes: 1_048_576, types: ["image/png", "image/webp", "image/jpeg"] /* no SVG: script-capable */ },
  STUDENT_PHOTO: { maxBytes: 2_097_152, types: ["image/png", "image/jpeg", "image/webp"] },
  STUDENT_DOCUMENT: { maxBytes: 10_485_760, types: ["application/pdf", "image/png", "image/jpeg"] },
  STAFF_DOCUMENT: { maxBytes: 10_485_760, types: ["application/pdf", "image/png", "image/jpeg"] },
  ADMISSION_DOCUMENT: { maxBytes: 10_485_760, types: ["application/pdf", "image/png", "image/jpeg"] },
} as const;
export type FilePurpose = keyof typeof FILE_PURPOSES;

export const uploadIntentSchema = z
  .object({
    purpose: z.enum(Object.keys(FILE_PURPOSES) as [FilePurpose, ...FilePurpose[]]),
    fileName: z.string().trim().min(1).max(200),
    contentType: z.string().trim().max(100),
    sizeBytes: z.number().int().positive(),
  })
  .superRefine((v, ctx) => {
    const rule = FILE_PURPOSES[v.purpose];
    if (!(rule.types as readonly string[]).includes(v.contentType)) ctx.addIssue({ code: "custom", path: ["contentType"], message: `Allowed: ${rule.types.join(", ")}` });
    if (v.sizeBytes > rule.maxBytes) ctx.addIssue({ code: "custom", path: ["sizeBytes"], message: `Max ${Math.round(rule.maxBytes / 1024)} KB` });
  });
export type UploadIntentInput = z.infer<typeof uploadIntentSchema>;
