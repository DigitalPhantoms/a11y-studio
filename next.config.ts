import type { NextConfig } from "next";
import { readPlatformConfig, validatePlatformConfig } from "./app/lib/platform/config";

const isDev = process.env.NODE_ENV === "development";

/*
 * The backend this build uses (app/lib/platform/config.ts). With nothing set,
 * work stays in the browser and the policy below is unchanged. A remote
 * store adds exactly its API origin, and OIDC sign-in its issuer origin, to
 * connect-src; nothing else changes. A bad setup fails the build here.
 */
const platform = readPlatformConfig();
const { connectOrigins } = validatePlatformConfig(platform);
if (platform.auth === "dev" && !isDev) {
  console.warn(
    "\n\u26a0 NEXT_PUBLIC_A11Y_AUTH=dev: anyone can sign in as anyone. Use it only for local testing.\n",
  );
}
const connectSrc = ["'self'", "blob:", "data:", ...connectOrigins].join(" ");

/**
 * Content Security Policy. See docs/compliance/soc2.md before
 * loosening any directive: every added source must be justified there.
 *
 * - script-src 'unsafe-inline': Next.js inlines hydration data in statically
 *   rendered pages, and a nonce would force every page to render per request.
 *   'unsafe-eval' is development-only (React's debugging stacks).
 * - 'wasm-unsafe-eval': the PDF engine compiles HarfBuzz (public/pdf-engine).
 * - blob:: generated PDFs are blob URLs that pdf.js fetches and renders.
 * - data:: images users add to templates are stored as data URLs.
 * - No third-party origins by default: the app sends user content nowhere.
 *   A self-hosted build that syncs adds only its own API and identity
 *   provider origins to connect-src (see above).
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  `connect-src ${connectSrc}`,
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  // Browsers ignore HSTS over plain HTTP, so this is harmless on localhost.
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value:
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // Other sites can't load the app's responses as images, scripts or other
  // no-cors resources (cross-site leak and Spectre defense).
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  // A separate build folder for the sync end-to-end tests
  // (playwright.sync.config.ts), so they never overwrite the default build.
  distDir: process.env.NEXT_DIST_DIR === ".next-sync" ? ".next-sync" : ".next",
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    resolveAlias: {
      // HarfBuzz's Emscripten loader imports Node's "module" builtin behind a
      // Node-only branch; browser bundles get a stub.
      module: { browser: "./app/lib/pdf-engine/node-module-stub.ts" },
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
