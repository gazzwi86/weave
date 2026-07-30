// @vitest-environment node
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { signingKey, signS3Request, type S3Config } from "./s3";

/*
 * AWS's OWN published vector for the signing-key derivation ("Examples of how to derive
 * a signing key for Signature Version 4" in the Signing AWS API Requests docs). It is
 * the only part of SigV4 with a canonical answer that is not this repo's own output, so
 * it is the one assertion that can fail on a bug rather than merely on a change.
 */
describe("signingKey", () => {
  it("matches AWS's published derivation vector", () => {
    expect(
      signingKey(
        "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
        "20150830",
        "us-east-1",
        "iam",
      ).toString("hex"),
    ).toBe("c4afb1cc5771d871763a393e44b703571b55cc28424d1a5e86da6ed3c154a4b9");
  });
});

const config: S3Config = {
  endpoint: "http://localhost:9000",
  bucket: "weave-exports",
  region: "us-east-1",
  accessKeyId: "weave",
  secretAccessKey: "weavesecret",
};

// One frozen instant, so the signature below is a value and not a moving target.
const AT = new Date("2026-07-30T11:22:33.456Z");

describe("signS3Request", () => {
  it("addresses the object path-style and signs the port with the host", () => {
    const put = signS3Request(
      config,
      {
        method: "PUT",
        key: "exports/v14.tar",
        body: Buffer.from("tar"),
        contentType: "application/x-tar",
      },
      AT,
    );
    expect(put.url).toBe("http://localhost:9000/weave-exports/exports/v14.tar");
    // The port is part of the signed host — dropping it is a silent 403.
    expect(put.headers.host).toBe("localhost:9000");
    // Milliseconds stripped, basic ISO 8601.
    expect(put.headers["x-amz-date"]).toBe("20260730T112233Z");
    // The real payload digest of "tar", not UNSIGNED-PAYLOAD.
    expect(put.headers["x-amz-content-sha256"]).toBe(
      createHash("sha256").update("tar").digest("hex"),
    );
  });

  it("signs only the headers it actually sends — a GET has no content-type", () => {
    const get = signS3Request(config, { method: "GET", key: "exports/v14.tar" }, AT);
    expect(get.headers.authorization).toContain(
      "SignedHeaders=host;x-amz-content-sha256;x-amz-date,",
    );
    // sha256 of the empty payload, computed the same way as a PUT's body.
    expect(get.headers["x-amz-content-sha256"]).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    const put = signS3Request(
      config,
      {
        method: "PUT",
        key: "exports/v14.tar",
        body: Buffer.alloc(0),
        contentType: "application/x-tar",
      },
      AT,
    );
    expect(put.headers.authorization).toContain(
      "SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date,",
    );
  });

  it("puts the credential scope and the signature in the Authorization header", () => {
    const { headers } = signS3Request(
      config,
      { method: "GET", key: "exports/v14.tar" },
      AT,
    );
    expect(headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=weave\/20260730\/us-east-1\/s3\/aws4_request, SignedHeaders=[a-z0-9;-]+, Signature=[0-9a-f]{64}$/,
    );
  });

  it("changes the signature when the body changes — the payload is really signed", () => {
    const sig = (body: Buffer) =>
      signS3Request(config, { method: "PUT", key: "exports/v14.tar", body }, AT).headers
        .authorization;
    expect(sig(Buffer.from("a"))).not.toBe(sig(Buffer.from("b")));
  });
});
