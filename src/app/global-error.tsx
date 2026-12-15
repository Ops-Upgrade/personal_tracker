"use client";

import { useEffect } from "react";
import { logError } from "@/lib/logger";

/**
 * Root-level error boundary for personal_tracker.
 *
 * Catches unhandled errors that bubble past all nested error.tsx
 * boundaries, including errors in the root layout. Must be a Client
 * Component and must include its own <html> and <body> tags because
 * the root layout may have failed to render.
 *
 * Renders a safe, opaque message — never exposes the raw error. The
 * server-generated digest is shown subtly for correlation with server
 * logs; logError is silent in the production browser console.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    logError("app.globalError", error, { digest: error.digest });
  }, [error]);

  return (
    <html lang="en">
      <body>
        <div
          style={{
            display: "flex",
            minHeight: "100vh",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: "1rem",
            padding: "1rem",
            textAlign: "center",
            fontFamily: "system-ui, sans-serif",
          }}
        >
          <h2 style={{ fontSize: "1.125rem", fontWeight: 600, margin: 0 }}>
            Something went wrong
          </h2>
          <p style={{ fontSize: "0.875rem", color: "#71717a", margin: 0 }}>
            An unexpected error occurred. Please refresh the page.
          </p>
          {error.digest && (
            <p style={{ fontSize: "0.75rem", color: "#a1a1aa", margin: 0 }}>
              Ref: {error.digest}
            </p>
          )}
          <button
            onClick={reset}
            style={{
              borderRadius: "0.375rem",
              backgroundColor: "#18181b",
              color: "#fff",
              padding: "0.5rem 1rem",
              fontSize: "0.875rem",
              border: "none",
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
