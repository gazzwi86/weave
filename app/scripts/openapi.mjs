/**
 * Generate public/openapi.json from the zod endpoint registry.
 *
 *   pnpm openapi          regenerate
 *   pnpm openapi --check  fail (exit 1) if the committed spec is stale — CI gate
 *
 * No OpenAPI dependency: zod v4's native z.toJSONSchema() emits draft 2020-12,
 * which is what OpenAPI 3.1 consumes. Runs the TS registry via Node's built-in
 * type stripping (Node >= 22.18).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { ProblemSchema } from "../src/lib/schemas/common.ts";
import { ROUTES } from "../src/lib/schemas/registry.ts";

const OUT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../public/openapi.json",
);

const toSchema = (schema, io) => {
  const json = z.toJSONSchema(schema, { target: "draft-2020-12", io, reused: "inline" });
  delete json.$schema; // implied by OpenAPI 3.1's jsonSchemaDialect
  return json;
};

const PROBLEM_JSON_SCHEMA = toSchema(ProblemSchema, "output");

function responseObject(res) {
  const out = { description: res.description };
  if (res.problem) {
    out.content = {
      "application/problem+json": { schema: { $ref: "#/components/schemas/Problem" } },
    };
  } else if (res.schema) {
    out.content = { "application/json": { schema: toSchema(res.schema, "output") } };
  }
  if (res.headers?.length) {
    out.headers = Object.fromEntries(
      res.headers.map((h) => [
        h.name,
        { description: h.description, schema: { type: "string" } },
      ]),
    );
  }
  return out;
}

function operationObject(route) {
  const op = {
    tags: [route.tag],
    summary: route.summary,
    operationId:
      route.method +
      route.path
        .replace("/api/v1", "")
        .replaceAll(/[/{}]+/g, "-")
        .replace(/-$/, ""),
    responses: {},
  };
  if (route.description) op.description = route.description;
  const params = [
    ...(route.params ?? []).map((p) => ({
      name: p.name,
      in: "path",
      required: true,
      description: p.description,
      schema: { type: "string" },
    })),
    ...(route.query ?? []).map((q) => ({
      name: q.name,
      in: "query",
      required: false,
      description: q.description,
      schema: { type: "string" },
    })),
    ...(route.requestHeaders ?? []).map((h) => ({
      name: h.name,
      in: "header",
      required: false,
      description: h.description,
      schema: { type: "string" },
    })),
  ];
  if (params.length) op.parameters = params;
  if (route.body) {
    op.requestBody = {
      required: true,
      content: { "application/json": { schema: toSchema(route.body, "input") } },
    };
  }
  for (const res of route.responses)
    op.responses[String(res.status)] = responseObject(res);
  return op;
}

const paths = {};
for (const route of ROUTES) {
  paths[route.path] ??= {};
  paths[route.path][route.method] = operationObject(route);
}

const doc = {
  openapi: "3.1.0",
  jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema",
  info: {
    title: "Weave BFF",
    version: "0.1.0",
    description:
      "Backend-for-frontend for the Weave ontology workspace (mock data tier). " +
      "Vertical-slice endpoints per page — see .SPEC.md for conventions: RFC 9457 errors, " +
      "RFC 5988 pagination, RFC 7644-style filtering, Idempotency-Key, chaos modes.",
  },
  servers: [{ url: "/", description: "Same-origin Next.js route handlers" }],
  tags: [...new Set(ROUTES.map((r) => r.tag))].map((name) => ({ name })),
  paths,
  components: { schemas: { Problem: PROBLEM_JSON_SCHEMA } },
};

const next = JSON.stringify(doc, null, 2) + "\n";

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(OUT, "utf8");
  } catch {
    /* missing counts as stale */
  }
  if (current !== next) {
    console.error(
      "public/openapi.json is stale — run `pnpm openapi` and commit the result.",
    );
    process.exit(1);
  }
  console.log("openapi.json is fresh.");
} else {
  writeFileSync(OUT, next);
  console.log(`wrote ${OUT} (${String(Object.keys(paths).length)} paths)`);
}
