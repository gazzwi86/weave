/*
 * Developer reference for the BFF — renders public/openapi.json (regenerate
 * with `pnpm openapi`). Deliberately dependency-free: a minimal reader, not a
 * full Swagger UI. Dev tooling page, not part of the product UI tree.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

interface Operation {
  summary?: string;
  description?: string;
  tags?: string[];
  parameters?: { name: string; in: string; description?: string }[];
  responses: Record<string, { description: string }>;
}
interface OpenApiDoc {
  info: { title: string; version: string; description?: string };
  paths: Record<string, Record<string, Operation>>;
}

const METHOD_COLOR: Record<string, string> = {
  get: "#22d3ee",
  post: "#34d399",
  patch: "#fbbf24",
};

function loadSpec(): OpenApiDoc {
  const file = path.join(process.cwd(), "public/openapi.json");
  return JSON.parse(readFileSync(file, "utf8")) as OpenApiDoc;
}

export const metadata = { title: "Weave BFF — API docs" };

export default function ApiDocsPage() {
  const spec = loadSpec();
  const ops = Object.entries(spec.paths).flatMap(([route, methods]) =>
    Object.entries(methods).map(([method, op]) => ({ route, method, op })),
  );
  const tags = [...new Set(ops.map(({ op }) => op.tags?.[0] ?? "Other"))];

  return (
    <main
      style={{
        maxWidth: 880,
        margin: "0 auto",
        padding: "40px 24px",
        fontFamily: "ui-sans-serif, system-ui, sans-serif",
        color: "#e6ebf4",
        background: "#0a0e14",
        minHeight: "100vh",
      }}
    >
      <h1 style={{ fontSize: 26, margin: 0 }}>
        {spec.info.title}{" "}
        <span style={{ fontSize: 14, color: "#8b98b8", fontWeight: 400 }}>
          v{spec.info.version} · OpenAPI 3.1 ·{" "}
          <a href="/openapi.json" style={{ color: "#22d3ee" }}>
            openapi.json
          </a>
        </span>
      </h1>
      <p style={{ color: "#8b98b8", fontSize: 14, lineHeight: 1.6 }}>
        {spec.info.description}
      </p>
      {tags.map((tag) => (
        <section key={tag}>
          <h2
            style={{
              fontSize: 15,
              color: "#8b98b8",
              margin: "28px 0 8px",
              textTransform: "uppercase",
              letterSpacing: 1,
            }}
          >
            {tag}
          </h2>
          {ops
            .filter(({ op }) => (op.tags?.[0] ?? "Other") === tag)
            .map(({ route, method, op }) => (
              <details
                key={method + route}
                style={{
                  border: "1px solid #232c3d",
                  borderRadius: 8,
                  padding: "10px 14px",
                  marginBottom: 8,
                  background: "#101828",
                }}
              >
                <summary
                  style={{
                    cursor: "pointer",
                    display: "flex",
                    gap: 10,
                    alignItems: "baseline",
                  }}
                >
                  <code
                    style={{
                      color: METHOD_COLOR[method] ?? "#e6ebf4",
                      fontWeight: 700,
                      textTransform: "uppercase",
                      fontSize: 12,
                      minWidth: 44,
                    }}
                  >
                    {method}
                  </code>
                  <code style={{ fontSize: 13.5 }}>{route}</code>
                  <span style={{ color: "#8b98b8", fontSize: 13 }}>{op.summary}</span>
                </summary>
                {op.description ? (
                  <p
                    style={{
                      fontSize: 13,
                      color: "#b7c1d6",
                      lineHeight: 1.6,
                      margin: "10px 0 0",
                    }}
                  >
                    {op.description}
                  </p>
                ) : null}
                {op.parameters?.length ? (
                  <ul
                    style={{
                      fontSize: 12.5,
                      color: "#8b98b8",
                      margin: "8px 0 0",
                      paddingLeft: 18,
                    }}
                  >
                    {op.parameters.map((p) => (
                      <li key={p.in + p.name}>
                        <code>{p.name}</code> ({p.in}) — {p.description}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p style={{ fontSize: 12.5, color: "#8b98b8", margin: "8px 0 0" }}>
                  Responses:{" "}
                  {Object.entries(op.responses).map(([code, r]) => (
                    <span key={code} style={{ marginRight: 10 }}>
                      <code
                        style={{ color: code.startsWith("2") ? "#34d399" : "#f87171" }}
                      >
                        {code}
                      </code>{" "}
                      {r.description}
                    </span>
                  ))}
                </p>
              </details>
            ))}
        </section>
      ))}
    </main>
  );
}
