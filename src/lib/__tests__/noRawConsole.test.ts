import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Issue #105 invariant pin: zero raw console.(log|warn|debug|info|error)
 * calls anywhere in src/ outside src/lib/logger.ts.
 *
 * Every failure path must funnel through `logError` — raw console calls
 * bypass the runtime boundary policy (browser production silence) and the
 * structured redaction the logger enforces. This test fails until an
 * offender is routed through the logger. (The pattern is assembled from
 * string parts so this file can never match itself.)
 */

const CONSOLE_CALL_RE = new RegExp(
  "console" + "\\." + "(log|warn|debug|info|error)" + "\\s*\\("
);

const SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** Path (relative to src/, forward slashes) of the sanctioned console owner. */
const ALLOWED = "lib/logger.ts";

function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (
        entry === "__tests__" ||
        entry === "node_modules" ||
        entry === ".next"
      ) {
        continue;
      }
      files.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      files.push(full);
    }
  }
  return files;
}

describe("no raw console.* calls in app code (issue #105)", () => {
  it("src/ contains no console.(log|warn|debug|info|error) outside src/lib/logger.ts", () => {
    const violations: string[] = [];
    for (const file of collectSourceFiles(SRC_DIR)) {
      if (relative(SRC_DIR, file).replaceAll("\\", "/") === ALLOWED) continue;
      const content = readFileSync(file, "utf8");
      const match = CONSOLE_CALL_RE.exec(content);
      if (match) {
        violations.push(`${relative(SRC_DIR, file)}: console.${match[1]}(...)`);
      }
    }
    expect(violations).toEqual([]);
  });
});
