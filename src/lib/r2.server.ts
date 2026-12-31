import { AwsClient } from "aws4fetch";

type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  client: AwsClient;
};

let cachedConfig: R2Config | null = null;

export function getR2Config(): R2Config {
  if (cachedConfig) return cachedConfig;
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET_NAME?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error("R2 storage is not configured.");
  }
  if (!/^[a-f0-9]{32}$/i.test(accountId)) {
    throw new Error("R2_ACCOUNT_ID must be the 32-character hexadecimal Cloudflare account ID.");
  }
  const client = new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: "s3",
    region: "auto",
  });
  cachedConfig = { accountId, accessKeyId, secretAccessKey, bucket, client };
  return cachedConfig;
}

export function r2BucketName(): string {
  return getR2Config().bucket;
}

function encodeKey(key: string): string {
  return key
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}

function objectUrl(key: string, query?: Record<string, string>): URL {
  const cfg = getR2Config();
  const url = new URL(
    `https://${cfg.accountId}.r2.cloudflarestorage.com/${encodeURIComponent(cfg.bucket)}/${encodeKey(key)}`,
  );
  if (query) {
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  }
  return url;
}

export function makeVideoStorageKey(workspaceId: string, assetId: string): string {
  return `workspaces/${workspaceId}/videos/${assetId}/source`;
}

async function signedFetch(
  key: string,
  init: RequestInit & { query?: Record<string, string> },
): Promise<Response> {
  const { query, ...rest } = init;
  const url = objectUrl(key, query);
  return getR2Config().client.fetch(url.toString(), rest);
}

async function presign(
  method: string,
  key: string,
  expiresSeconds: number,
  opts: { query?: Record<string, string>; headers?: Record<string, string> } = {},
): Promise<string> {
  const url = objectUrl(key, opts.query);
  url.searchParams.set("X-Amz-Expires", String(expiresSeconds));
  const cfg = getR2Config();
  const req = await cfg.client.sign(
    new Request(url.toString(), { method, headers: opts.headers }),
    { aws: { signQuery: true, allHeaders: true } },
  );
  return req.url;
}

export const UPLOAD_URL_TTL_SECONDS = 15 * 60;
export const PREVIEW_URL_TTL_SECONDS = 10 * 60;

export async function presignSinglePut(key: string, contentType: string): Promise<string> {
  return presign("PUT", key, UPLOAD_URL_TTL_SECONDS, {
    headers: { "Content-Type": contentType },
  });
}

export async function presignMultipartPart(
  key: string,
  uploadId: string,
  partNumber: number,
): Promise<string> {
  return presign("PUT", key, UPLOAD_URL_TTL_SECONDS, {
    query: { partNumber: String(partNumber), uploadId },
    headers: { "Content-Type": "application/octet-stream" },
  });
}

export async function presignPreview(key: string): Promise<string> {
  return presign("GET", key, PREVIEW_URL_TTL_SECONDS);
}

export async function createMultipartUpload(key: string, contentType: string): Promise<string> {
  const resp = await signedFetch(key, {
    method: "POST",
    query: { uploads: "" },
    headers: { "Content-Type": contentType },
  });
  const text = await resp.text();
  if (!resp.ok) throw new Error(`R2 multipart init failed (${resp.status}).`);
  const match = /<UploadId>([^<]+)<\/UploadId>/i.exec(text);
  if (!match) throw new Error("R2 multipart init returned no upload id.");
  return decodeXml(match[1]);
}

export type CompletedPart = { partNumber: number; etag: string };

export async function completeMultipartUpload(
  key: string,
  uploadId: string,
  parts: CompletedPart[],
): Promise<void> {
  const body =
    "<CompleteMultipartUpload>" +
    parts
      .map(
        (p) =>
          `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${escapeXml(normalizeEtag(p.etag))}</ETag></Part>`,
      )
      .join("") +
    "</CompleteMultipartUpload>";
  const resp = await signedFetch(key, {
    method: "POST",
    query: { uploadId },
    headers: { "Content-Type": "application/xml" },
    body,
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => "");
    throw new Error(`R2 multipart complete failed (${resp.status}): ${txt.slice(0, 200)}`);
  }
}

export async function abortMultipartUpload(key: string, uploadId: string): Promise<void> {
  const resp = await signedFetch(key, {
    method: "DELETE",
    query: { uploadId },
  });
  if (!resp.ok && resp.status !== 404) {
    throw new Error(`R2 multipart abort failed (${resp.status}).`);
  }
}

export async function deleteObject(key: string): Promise<void> {
  const resp = await signedFetch(key, { method: "DELETE" });
  if (!resp.ok && resp.status !== 404) {
    throw new Error(`R2 delete failed (${resp.status}).`);
  }
}

export type R2Head = {
  size: number;
  contentType: string;
  etag: string | null;
};

export async function headObject(key: string): Promise<R2Head | null> {
  const resp = await signedFetch(key, { method: "HEAD" });
  if (resp.status === 404) return null;
  if (!resp.ok) throw new Error(`R2 head failed (${resp.status}).`);
  const length = Number(resp.headers.get("content-length") ?? "NaN");
  if (!Number.isFinite(length)) throw new Error("R2 object size is unavailable.");
  return {
    size: length,
    contentType: (resp.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(),
    etag: resp.headers.get("etag"),
  };
}

/** Stream only the requested byte range. The caller must consume or cancel the body. */
export async function getObjectRange(
  key: string,
  firstByte: number,
  lastByte: number,
): Promise<Response> {
  const resp = await signedFetch(key, {
    method: "GET",
    headers: { Range: `bytes=${firstByte}-${lastByte}` },
  });
  if (resp.status !== 206 && resp.status !== 200) {
    const txt = await resp.text().catch(() => "");
    throw new Error(`R2 range read failed (${resp.status}): ${txt.slice(0, 160)}`);
  }
  return resp;
}

/** Read a small prefix for container sniffing; never used for full files. */
export async function readObjectPrefix(key: string, maxBytes = 512): Promise<Uint8Array> {
  const resp = await getObjectRange(key, 0, maxBytes - 1);
  const buf = await resp.arrayBuffer();
  return new Uint8Array(buf).slice(0, maxBytes);
}

function normalizeEtag(value: string): string {
  const trimmed = value.trim();
  const bare = trimmed.replace(/^"+|"+$/g, "");
  if (!/^[a-f0-9]{16,64}$/i.test(bare)) throw new Error("Invalid upload ETag.");
  return `"${bare}"`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function decodeXml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}
