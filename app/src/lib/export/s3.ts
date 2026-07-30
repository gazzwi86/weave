/**
 * AWS Signature Version 4, for the two request shapes the exporter needs: PUT one
 * object, GET one object back. Nothing else.
 *
 * WHY NOT `@aws-sdk/client-s3`. It pulled ~11MB of transitive dependencies to issue a
 * single `PutObjectCommand` against one endpoint with one credential pair. SigV4 for a
 * request with no query string, no multipart upload and no chunked payload signing is
 * the ~50 lines below, and it fails LOUDLY — a wrong signature is
 * `403 SignatureDoesNotMatch`, never a silently corrupt object — so the risk of hand
 * rolling it is bounded and observable. `s3.test.ts` pins the derivation against AWS's
 * own published signing-key vector and `index.test.ts` PUTs and GETs a real object
 * through MinIO.
 *
 * PATH-STYLE ADDRESSING (`{endpoint}/{bucket}/{key}`), which is what the local MinIO
 * stack serves and what `forcePathStyle: true` asked the SDK for. Virtual-host style
 * (`{bucket}.{endpoint}`) is not implemented: it would change the signed `host` header
 * and nothing here needs it.
 */
import { createHash, createHmac } from "node:crypto";

const ALGORITHM = "AWS4-HMAC-SHA256";
const SERVICE = "s3";
const TERMINATOR = "aws4_request";

const sha256hex = (data: Buffer | string): string =>
  createHash("sha256").update(data).digest("hex");

const hmac = (key: Buffer | string, data: string): Buffer =>
  createHmac("sha256", key).update(data).digest();

/**
 * `AWS4{secret}` → date → region → service → terminator. Exported because it is the one
 * step with a PUBLISHED test vector, and a vector test is the only thing that catches a
 * signing bug without a network round trip.
 */
export function signingKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service: string = SERVICE,
): Buffer {
  return hmac(
    hmac(hmac(hmac(`AWS4${secretAccessKey}`, dateStamp), region), service),
    TERMINATOR,
  );
}

/**
 * RFC 3986 for one path segment. `encodeURIComponent` leaves `!'()*` alone and SigV4
 * wants them percent-encoded, so they are finished off by hand.
 *
 * ponytail: `exportKey` sanitises every key to `[\w.-]` before it gets here, so this
 * can only ever be the identity function today. Ceiling: it is here so an unsanitised
 * key from some future caller signs correctly rather than 403-ing. Upgrade path if
 * arbitrary keys ever arrive: nothing — this is already the rule.
 */
const encodeSegment = (segment: string): string =>
  encodeURIComponent(segment).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** The five values `.env.example` supplies. Read per call, never at import time. */
export interface S3Config {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface SignRequest {
  method: string;
  key: string;
  body?: Buffer;
  contentType?: string;
}

/** The signed URL and the exact headers that were signed. */
export interface SignedRequest {
  url: string;
  headers: Record<string, string>;
}

/**
 * Signs one path-style S3 request. Pure, and `now` is injectable for the same reason
 * `recordActivity`'s is: a frozen clock is what makes the signature assertable.
 *
 * `x-amz-date` and the credential scope's date are BOTH sliced from one string — two
 * reads of the clock can straddle midnight and produce a scope that disagrees with the
 * timestamp, which is a 403 that reproduces once a day.
 */
export function signS3Request(
  config: S3Config,
  request: SignRequest,
  now: Date = new Date(),
): SignedRequest {
  const base = new URL(config.endpoint);
  const prefix = base.pathname === "/" ? "" : base.pathname.replace(/\/$/, "");
  const path = `${prefix}/${encodeSegment(config.bucket)}/${request.key
    .split("/")
    .map(encodeSegment)
    .join("/")}`;

  // 20260730T112233Z — basic-format ISO 8601, milliseconds stripped.
  const amzDate = now.toISOString().replace(/[-:]|\.\d+/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256hex(request.body ?? Buffer.alloc(0));

  const headers: Record<string, string> = {
    host: base.host, // host, NOT hostname: the signed value carries the port.
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    ...(request.contentType === undefined ? {} : { "content-type": request.contentType }),
  };
  // Derived from the map, never hardcoded: a GET has no content-type and so signs a
  // shorter list than a PUT. Code-point order, NOT localeCompare — SigV4 specifies the
  // former and a locale could reorder the list into a 403.
  const signed = Object.keys(headers).sort((a, b) => (a < b ? -1 : 1));
  const canonicalHeaders = signed.map((h) => `${h}:${headers[h].trim()}\n`).join("");
  const signedHeaders = signed.join(";");

  const canonicalRequest = `${request.method}\n${path}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const scope = `${dateStamp}/${config.region}/${SERVICE}/${TERMINATOR}`;
  const stringToSign = `${ALGORITHM}\n${amzDate}\n${scope}\n${sha256hex(canonicalRequest)}`;
  const signature = hmac(
    signingKey(config.secretAccessKey, dateStamp, config.region),
    stringToSign,
  ).toString("hex");

  return {
    url: `${base.origin}${path}`,
    headers: {
      ...headers,
      authorization: `${ALGORITHM} Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  };
}

/** The exporter's env vars. Throws rather than signing with `""` and 403-ing later. */
export function s3Config(): S3Config {
  const config = {
    endpoint: process.env.S3_ENDPOINT,
    bucket: process.env.S3_BUCKET,
    region: process.env.S3_REGION,
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
  };
  const missing = Object.entries(config)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length > 0) {
    throw new Error(`object storage is not configured: missing ${missing.join(", ")}`);
  }
  return config as S3Config;
}

/**
 * Signs and issues the request. Rejects on any non-2xx, with the body attached — S3 and
 * MinIO both answer with an XML `<Code>` that says exactly what is wrong, and swallowing
 * it turns a one-line fix into an afternoon.
 */
export async function s3Fetch(request: SignRequest): Promise<Response> {
  const { url, headers } = signS3Request(s3Config(), request);
  const response = await fetch(url, {
    method: request.method,
    headers,
    // `Buffer` types as `Uint8Array<ArrayBufferLike>`, which `BodyInit` does not accept
    // (it could be backed by a SharedArrayBuffer). One copy of the tarball on the one
    // upload path is cheaper than a cast that lies.
    body: request.body && new Uint8Array(request.body),
  });
  if (!response.ok) {
    throw new Error(
      `S3 ${request.method} ${request.key} failed: ${String(response.status)} ${await response.text()}`,
    );
  }
  return response;
}
