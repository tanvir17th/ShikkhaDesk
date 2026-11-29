/** File storage: presigned upload, verification, authorised short-lived reads (NFR-022, SRS 14.2 #9). */
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, bearer, createApp, login, ownerDb } from "./helpers.js";

// 1×1 transparent PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let ownerA: string;

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  ownerA = (await login(app, "principal@dhaka-ideal.test")).accessToken;
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

async function upload(token: string, body: Buffer, contentType = "image/png", fileName = "logo.png") {
  const intent = await api(app).post("/api/v1/tenant/files/upload-intents").set(bearer(token)).send({ purpose: "INSTITUTION_LOGO", fileName, contentType, sizeBytes: body.length });
  if (intent.status !== 201) return { intent };
  const put = await fetch(intent.body.uploadUrl, { method: "PUT", headers: intent.body.headers, body });
  return { intent, put };
}

describe("institution logo upload", () => {
  it("uploads via presigned URL, verifies the bytes, attaches, and serves a short-lived URL", async () => {
    const { intent, put } = await upload(ownerA, PNG);
    expect(put!.ok).toBe(true);
    expect(intent.body.uploadUrl).toContain("X-Amz-Signature");
    const fileId = intent.body.fileId;
    await api(app).patch(`/api/v1/tenant/institutions/${(await db.institution.findFirstOrThrow({ where: { code: "DIC" } })).id}`).set(bearer(ownerA)).send({ logoFileId: fileId }).expect(400); // not completed yet
    await api(app).post(`/api/v1/tenant/files/${fileId}/complete`).set(bearer(ownerA)).expect(200);
    const inst = await db.institution.findFirstOrThrow({ where: { code: "DIC" } });
    await api(app).patch(`/api/v1/tenant/institutions/${inst.id}`).set(bearer(ownerA)).send({ logoFileId: fileId }).expect(200);

    // Any member of the tenant can display the logo…
    const student = (await login(app, "01711000101")).accessToken;
    const url = await api(app).get(`/api/v1/tenant/files/${fileId}/url`).set(bearer(student)).expect(200);
    const got = await fetch(url.body.url);
    expect(Buffer.from(await got.arrayBuffer()).equals(PNG)).toBe(true);
    // …nobody outside it can, and the raw object is not publicly readable.
    const ownerB = (await login(app, "headmaster@ctg-model.test")).accessToken;
    await api(app).get(`/api/v1/tenant/files/${fileId}/url`).set(bearer(ownerB)).expect(404);
    const unsigned = url.body.url.split("?")[0];
    expect((await fetch(unsigned)).status).toBe(403);
  });

  it("rejects files whose bytes don't match the declared type", async () => {
    const { intent } = await upload(ownerA, Buffer.from("<html>not a png</html>"), "image/png", "evil.png");
    const res = await api(app).post(`/api/v1/tenant/files/${intent.body.fileId}/complete`).set(bearer(ownerA)).expect(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect((await db.fileAsset.findUniqueOrThrow({ where: { id: intent.body.fileId } })).status).toBe("REJECTED");
  });

  it("refuses disallowed types, oversize files and users without permission", async () => {
    const svg = await upload(ownerA, Buffer.from("<svg/>"), "image/svg+xml", "x.svg");
    expect(svg.intent.status).toBe(400);
    const big = await api(app).post("/api/v1/tenant/files/upload-intents").set(bearer(ownerA)).send({ purpose: "INSTITUTION_LOGO", fileName: "big.png", contentType: "image/png", sizeBytes: 5_000_000 });
    expect(big.status).toBe(400);
    const teacher = await login(app, "rahima.akter@example.test", { tenantSlug: "dhaka-ideal" });
    const denied = await upload(teacher.accessToken, PNG);
    expect(denied.intent.status).toBe(403);
  });
});
