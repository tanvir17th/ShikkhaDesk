"use client";

import type { FilePurpose } from "@shikkhadesk/shared";
import { api, ApiError } from "./api";

/** Presigned direct-to-storage upload: intent → PUT bytes → server verification. */
export async function uploadFile(purpose: FilePurpose, file: File): Promise<string> {
  const intent = await api<{ fileId: string; uploadUrl: string; headers: Record<string, string> }>("tenant/files/upload-intents", {
    method: "POST",
    body: { purpose, fileName: file.name, contentType: file.type, sizeBytes: file.size },
  });
  const put = await fetch(intent.uploadUrl, { method: "PUT", headers: intent.headers, body: file });
  if (!put.ok) throw new ApiError(put.status, "INTERNAL", "Upload to storage failed. Please try again.");
  await api(`tenant/files/${intent.fileId}/complete`, { method: "POST" });
  return intent.fileId;
}

export async function fileUrl(fileId: string) {
  return (await api<{ url: string }>(`tenant/files/${fileId}/url`)).url;
}
