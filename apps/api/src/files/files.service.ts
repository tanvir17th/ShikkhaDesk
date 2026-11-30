import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { FILE_PURPOSES, type FilePurpose, type Permission, type UploadIntentInput } from "@shikkhadesk/shared";
import { AuditService } from "../audit/audit.service.js";
import { can } from "../authz/access-policy.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { studentScopeWhere } from "../students/student-access.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { ObjectStorage } from "./object-storage.service.js";

/** Who may upload / read each kind of file. */
const WRITE: Record<FilePurpose, Permission> = {
  INSTITUTION_LOGO: "institution.manage",
  STUDENT_PHOTO: "student.manage",
  STUDENT_DOCUMENT: "student.manage",
  STAFF_DOCUMENT: "staff.manage",
  ADMISSION_DOCUMENT: "admission.manage",
};
const READ: Record<FilePurpose, Permission | "any-member"> = {
  INSTITUTION_LOGO: "any-member",
  STUDENT_PHOTO: "student.read",
  STUDENT_DOCUMENT: "student.manage",
  STAFF_DOCUMENT: "staff.manage",
  ADMISSION_DOCUMENT: "admission.read",
};

/** Magic numbers — the declared content type must match the actual bytes. */
const SIGNATURES: Record<string, (b: Uint8Array) => boolean> = {
  "image/png": (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/webp": (b) => String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP",
  "application/pdf": (b) => String.fromCharCode(...b.slice(0, 5)) === "%PDF-",
};

/**
 * FileStorage (NFR-022): server-issued keys under the tenant prefix, presigned direct
 * upload, then verification (size + type + magic bytes) before the file becomes AVAILABLE.
 * Malware scanning is a pluggable step: files are marked NOT_SCANNED until a scanner exists.
 */
@Injectable()
export class FilesService {
  constructor(
    private readonly db: TenantDb,
    private readonly storage: ObjectStorage,
    private readonly audit: AuditService,
  ) {}

  async createUploadIntent(p: Principal, input: UploadIntentInput) {
    if (!can(p, WRITE[input.purpose])) throw new AppException("FORBIDDEN", "You can’t upload this kind of file.");
    const tenantId = p.tenant!.tenantId;
    const ext = input.fileName.includes(".") ? input.fileName.split(".").pop()!.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) : "bin";
    // Key is chosen by the server, never by the client; tenant-prefixed for lifecycle rules.
    const storageKey = `tenants/${tenantId}/${input.purpose.toLowerCase()}/${randomUUID()}.${ext}`;
    const file = await this.db.run((tx) =>
      tx.fileAsset.create({
        data: {
          tenantId,
          purpose: input.purpose,
          storageKey,
          fileName: input.fileName,
          contentType: input.contentType,
          sizeBytes: input.sizeBytes,
          uploadedById: p.userId,
        },
        select: { id: true },
      }),
    );
    const uploadUrl = await this.storage.presignPut(storageKey, input.contentType, input.sizeBytes);
    return {
      fileId: file.id,
      uploadUrl,
      method: "PUT" as const,
      headers: { "Content-Type": input.contentType },
      expiresInSeconds: ObjectStorage.urlTtl.upload,
    };
  }

  async complete(p: Principal, fileId: string) {
    const outcome = await this.db.run(async (tx) => {
      const file = await tx.fileAsset.findUnique({ where: { id: fileId } });
      if (!file || file.uploadedById !== p.userId) throw new AppException("NOT_FOUND", "File not found.");
      if (file.status !== "PENDING_UPLOAD") return { id: file.id, status: file.status, reason: null };

      const head = await this.storage.head(file.storageKey);
      let reason: string | null = null;
      if (!head) reason = "upload_missing";
      else if (head.size !== file.sizeBytes) reason = "size_mismatch";
      else if (!SIGNATURES[file.contentType]?.(await this.storage.firstBytes(file.storageKey))) reason = "content_mismatch";

      const status = reason ? "REJECTED" : "AVAILABLE";
      await tx.fileAsset.update({ where: { id: file.id }, data: { status, completedAt: new Date() } });
      await this.audit.inTenant(tx, {
        tenantId: file.tenantId,
        action: reason ? "file.rejected" : "file.uploaded",
        actorUserId: p.userId,
        targetType: "file",
        targetId: file.id,
        metadata: { purpose: file.purpose, sizeBytes: file.sizeBytes, ...(reason ? { reason } : {}) },
      });
      return { id: file.id, status, reason };
    });
    // Thrown AFTER commit so the REJECTED status and its audit event persist.
    if (outcome.reason) throw new AppException("VALIDATION_FAILED", "The uploaded file didn’t match its declared type or size.");
    return { id: outcome.id, status: outcome.status };
  }

  /** Short-lived signed URL after an authorisation check (SRS 14.2 #9: no guessable URLs). */
  async downloadUrl(p: Principal, fileId: string) {
    const file = await this.db.run(async (tx) => {
      const f = await tx.fileAsset.findUnique({ where: { id: fileId } });
      // A photo is student data: holding student.read somewhere is not enough, THIS student must
      // be in scope (or the caller just uploaded it and hasn't attached it yet).
      if (f?.purpose === "STUDENT_PHOTO" && f.uploadedById !== p.userId && !(await tx.student.findFirst({ where: { AND: [{ photoFileId: fileId }, studentScopeWhere(p, "student.read")] }, select: { id: true } }))) return null;
      return f;
    });
    if (!file || file.status !== "AVAILABLE") throw new AppException("NOT_FOUND", "File not found.");
    const rule = READ[file.purpose];
    if (rule !== "any-member" && !can(p, rule)) throw new AppException("NOT_FOUND", "File not found.");
    return {
      url: await this.storage.presignGet(file.storageKey, file.fileName, file.contentType, file.purpose !== "STUDENT_DOCUMENT" && file.purpose !== "ADMISSION_DOCUMENT"),
      expiresInSeconds: ObjectStorage.urlTtl.download,
    };
  }

  /** Validates that a file id can be attached as `purpose` (used by institution/student updates). */
  async assertAttachable(tx: { fileAsset: { findUnique: (a: { where: { id: string } }) => Promise<{ purpose: string; status: string } | null> } }, fileId: string, purpose: FilePurpose) {
    const f = await tx.fileAsset.findUnique({ where: { id: fileId } });
    if (!f || f.status !== "AVAILABLE" || f.purpose !== purpose) throw new AppException("VALIDATION_FAILED", "Attach an uploaded file of the right type.");
  }
}

export { FILE_PURPOSES };
