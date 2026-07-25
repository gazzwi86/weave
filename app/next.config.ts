import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Minimal runtime for the Docker image — see the Dockerfile's `runner` stage.
  output: "standalone",
};

export default nextConfig;
