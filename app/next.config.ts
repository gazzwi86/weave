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
  outputFileTracingIncludes: {
    "/**": ["./node_modules/.pnpm/oxigraph@*/node_modules/oxigraph/*"],
  },
};

export default nextConfig;
