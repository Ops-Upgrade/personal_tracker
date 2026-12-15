import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  compiler: {
    /**
     * Strip console.* calls from production builds (native Next.js
     * compiler transform, zero runtime overhead) — EXCEPT console.error.
     *
     * console.error is kept so SERVER-side structured diagnostics reach
     * production logs. All error logging funnels through
     * src/lib/logger.ts, which emits single-line redacted JSON via
     * console.error in every environment — without this exclusion,
     * production server failures would leave no trace.
     *
     * The same transform would also keep console.error in the CLIENT
     * bundle, so browser silence in production is enforced by
     * src/lib/logger.ts instead: logError() returns before any console
     * output whenever `typeof window !== "undefined"` and
     * NODE_ENV === "production". Nothing is written to the browser
     * console in production; `removeConsole` strips the remaining
     * client-side noise (log, warn, debug, info).
     *
     * Dev builds keep console output untouched.
     */
    removeConsole:
      process.env.NODE_ENV === "production"
        ? { exclude: ["error"] }
        : false,
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
      },
      {
        protocol: "https",
        hostname: "image.tmdb.org",
      },
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
