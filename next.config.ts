import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  compiler: {
    /**
     * Strip console.* calls from production builds (native Next.js
     * compiler transform, zero runtime overhead) — EXCEPT console.error.
     *
     * console.error is kept so server-side diagnostics (TMDB proxy routes,
     * vault PIN, storage failures) actually reach production logs; without
     * this, production problems leave no trace. Browser-facing noise (log,
     * warn, debug) is still stripped. NOTE: this also keeps client-side
     * console.error — call sites must never log sensitive detail there
     * (the only client console.error sites are profile-update failures,
     * which log the logged-in user's own error detail — harmless).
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
