import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ENV, type Env } from "../config/env.js";

const UPLOAD_URL_TTL = 300; // 5 min to start the upload
const DOWNLOAD_URL_TTL = 120; // short-lived reads (SRS 6.3)

/** Thin S3 adapter. Bucket is private; access is only ever via short-lived presigned URLs. */
@Injectable()
export class ObjectStorage implements OnModuleInit {
  private readonly logger = new Logger("ObjectStorage");
  private readonly s3: S3Client;
  readonly bucket: string;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.bucket = env.S3_BUCKET;
    this.s3 = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
      // Presigned PUTs must not require checksum headers the browser won't send.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }

  async onModuleInit() {
    if (!this.env.S3_AUTO_CREATE_BUCKET) return;
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      try {
        await this.s3.send(new CreateBucketCommand({ Bucket: this.bucket }));
        this.logger.log(`created bucket ${this.bucket}`);
      } catch (e) {
        // API and worker may boot together and race to create it.
        if (!["BucketAlreadyOwnedByYou", "BucketAlreadyExists"].includes((e as Error).name)) throw e;
      }
    }
    try {
      await this.s3.send(
        new PutBucketCorsCommand({
          Bucket: this.bucket,
          CORSConfiguration: {
            CORSRules: [{ AllowedOrigins: this.env.CORS_ORIGINS, AllowedMethods: ["PUT", "GET"], AllowedHeaders: ["*"], MaxAgeSeconds: 600 }],
          },
        }),
      );
    } catch (e) {
      this.logger.warn(`could not set bucket CORS (${(e as Error).name}); browser uploads may need manual CORS setup`);
    }
  }

  presignPut(key: string, contentType: string, sizeBytes: number) {
    return getSignedUrl(this.s3, new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: contentType, ContentLength: sizeBytes }), {
      expiresIn: UPLOAD_URL_TTL,
    });
  }

  presignGet(key: string, fileName: string, contentType: string, inline = true, expiresIn = DOWNLOAD_URL_TTL) {
    const disposition = `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(fileName)}`;
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({ Bucket: this.bucket, Key: key, ResponseContentDisposition: disposition, ResponseContentType: contentType }),
      { expiresIn },
    );
  }

  /** Server-side write (generated exports). The bucket stays private. */
  async put(key: string, body: Uint8Array | string, contentType: string) {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType, CacheControl: "private, no-store" }));
  }

  /** Whole object, refusing anything larger than `maxBytes` (used for logos in PDFs). */
  async getBytes(key: string, maxBytes: number): Promise<Uint8Array | null> {
    const h = await this.head(key);
    if (!h || h.size > maxBytes) return null;
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return (await r.Body?.transformToByteArray()) ?? null;
  }

  async head(key: string) {
    try {
      const r = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { size: r.ContentLength ?? 0, contentType: r.ContentType ?? "" };
    } catch {
      return null;
    }
  }

  /** First bytes, for signature (magic number) verification. */
  async firstBytes(key: string, n = 16): Promise<Uint8Array> {
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: `bytes=0-${n - 1}` }));
    return (await r.Body?.transformToByteArray()) ?? new Uint8Array();
  }

  static readonly urlTtl = { upload: UPLOAD_URL_TTL, download: DOWNLOAD_URL_TTL };
}
