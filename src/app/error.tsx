"use client";

import { useEffect } from "react";
import { logError } from "@/lib/logger";

/**
 * Segment-level error boundary for personal_tracker.
 *
 * Catches unhandled errors thrown by any Server or Client Component
 * in the same route segment. Renders a safe, opaque message — never
 * exposes the raw error to the browser. The server-generated digest is
 * shown subtly so failures can be correlated with server logs (which
 * Next.js writes with the same digest); logError is silent in the
 * production browser console.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    logError("app.error", error, { digest: error.digest });
  }, [error]);

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 px-4 text-center">
      <h2 className="text-lg font-semibold text-zinc-800 dark:text-zinc-200">
        Something went wrong
      </h2>
      <p className="text-sm text-zinc-500 dark:text-zinc-400">
        An unexpected error occurred. Please try again.
      </p>
      {error.digest && (
        <p className="text-xs text-zinc-400 dark:text-zinc-500">
          Ref: {error.digest}
        </p>
      )}
      <button
        onClick={reset}
        className="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
      >
        Try again
      </button>
    </div>
  );
}
