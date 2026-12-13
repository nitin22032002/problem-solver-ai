import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

const SERVER_BACKEND_URL = "https://problem-solver-ai-api.onrender.com";
const LOCAL_BACKEND_URL = "http://127.0.0.1:8000";
const FRONTEND_ENV_KEYS = new Set([
  "NEXT_PUBLIC_RUNNING_MODE",
  "RUNNING_MODE",
  "NEXT_PUBLIC_API_BASE_URL",
  "BACKEND_INTERNAL_URL",
]);

function readRootFrontendEnv(): Record<string, string> {
  const rootEnvPath = path.resolve(__dirname, "..", ".env");
  if (!fs.existsSync(rootEnvPath)) {
    return {};
  }
  const result: Record<string, string> = {};
  const lines = fs.readFileSync(rootEnvPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    if (!FRONTEND_ENV_KEYS.has(key)) continue;
    const val = line
      .slice(eqIndex + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    if (val) {
      result[key] = val;
    }
  }
  return result;
}

const rootEnv = readRootFrontendEnv();

const rawMode = (
  process.env.NEXT_PUBLIC_RUNNING_MODE ||
  rootEnv.NEXT_PUBLIC_RUNNING_MODE ||
  process.env.RUNNING_MODE ||
  rootEnv.RUNNING_MODE ||
  (process.env.NODE_ENV === "production" ? "server" : "local")
)
  .trim()
  .toLowerCase();

const isServerMode = rawMode === "server" || rawMode === "production";
const resolvedRunningMode = isServerMode ? "server" : "local";

const backendInternalUrl = (
  process.env.BACKEND_INTERNAL_URL ||
  rootEnv.BACKEND_INTERNAL_URL ||
  (isServerMode ? SERVER_BACKEND_URL : LOCAL_BACKEND_URL)
).replace(/\/+$/, "");

const apiBaseOverride =
  process.env.NEXT_PUBLIC_API_BASE_URL || rootEnv.NEXT_PUBLIC_API_BASE_URL;

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  outputFileTracingRoot: path.resolve(__dirname),
  ...(process.env.NETLIFY ? {} : { output: "standalone" }),
  env: {
    NEXT_PUBLIC_RUNNING_MODE: resolvedRunningMode,
    ...(apiBaseOverride ? { NEXT_PUBLIC_API_BASE_URL: apiBaseOverride } : {}),
  },
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${backendInternalUrl}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
