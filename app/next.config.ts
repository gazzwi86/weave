import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Minimal runtime for the Docker image — see the Dockerfile's `runner` stage.
  output: "standalone",
  // oxigraph reads its own .wasm off disk, relative to its own file, at import time.
  // Bundled, that path is rewritten to the build-time placeholder `/ROOT/...` and
  // the load fails on every container boot (the projection then degrades to "stale",
  // which is how this was found). Left external, it is required from node_modules at
  // runtime and resolves its own directory; `outputFileTracingIncludes` is what puts
  // the .wasm there, because tracing follows JS imports and never sees it.
  serverExternalPackages: ["oxigraph"],
  // prompts/** is read off disk at runtime (src/lib/prompts) — same class of bug
  // as the .wasm above: tracing follows JS imports and never sees markdown.
  outputFileTracingIncludes: {
    "/**": [
      "./node_modules/.pnpm/oxigraph@*/node_modules/oxigraph/*",
      "./prompts/**/*",
      // The killable SPARQL executor is forked at runtime, never imported.
      "./workers/**/*",
    ],
  },
  turbopack: {
    // fork()'s path argument is not an import, but Turbopack still tries to
    // resolve it as one ("./ROOT/workers/…") and fails the production build —
    // and fork() takes none of the magic comments that would tell it not to
    // (docs/…/08-turbopack.md lists import/require/new Worker only). The
    // expression is untouched at runtime; the child is traced in above.
    ignoreIssue: [{ path: /src\/lib\/sparql/, title: /ROOT\/workers/ }],
  },
};

export default nextConfig;
