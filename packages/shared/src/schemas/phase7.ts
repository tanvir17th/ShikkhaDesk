import { z } from "zod";
import { isoDate, patchOf } from "./common.ts";
import { REPORTS, reportQuerySchema } from "./finance.ts";

// ── Tenant policies (FR-052) ──────────────────────────────────────────────────────
export const tenantSettingsSchema = z.object({
  notifyGuardianOnAbsence: z.boolean(),
  /** FR-072: also text announcements (SMS costs money → opt-in). */
  smsAnnouncements: z.boolean(),
  /** FR-072: web / mobile push to registered devices. */
  pushNotifications: z.boolean(),
});
export type TenantSettings = z.infer<typeof tenantSettingsSchema>;
export const updateTenantSettingsSchema = patchOf(tenantSettingsSchema).refine((v) => Object.keys(v).length > 0, "Nothing to update");
export const DEFAULT_TENANT_SETTINGS: TenantSettings = { notifyGuardianOnAbsence: false, smsAnnouncements: false, pushNotifications: true };

// ── Subject / period attendance (FR-047) ─────────────────────────────────────────
/** The day's timetable slots for a section, to pick a subject-period session from. */
export const attendanceSlotsQuerySchema = z.object({ sectionId: z.uuid(), date: isoDate });

// ── Exports (FR-081 – FR-083, NFR-023) ───────────────────────────────────────────
export const EXPORT_FORMATS = ["csv", "pdf"] as const;
export const EXPORT_STATUS = ["QUEUED", "RUNNING", "READY", "FAILED"] as const;
export type ExportStatus = (typeof EXPORT_STATUS)[number];
export const createExportSchema = z.object({
  report: z.enum(REPORTS),
  format: z.enum(EXPORT_FORMATS),
  lang: z.enum(["en", "bn"]).default("en"),
  filters: reportQuerySchema,
});
export type CreateExportInput = z.infer<typeof createExportSchema>;
/** Above this many rows the UI hands exports to the background queue instead of streaming them. */
export const SYNC_EXPORT_MAX_ROWS = 500;
