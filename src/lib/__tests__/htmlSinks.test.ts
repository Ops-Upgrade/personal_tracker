import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * D2-4 invariant pin: no raw HTML-script sinks anywhere in app code.
 *
 * The only sanctioned path for rendering Tiptap HTML as HTML is the
 * DOMPurify allowlist wrapper (src/lib/sanitizeHtml.ts). Any direct
 * innerHTML / outerHTML / insertAdjacentHTML / document.write /
 * dangerouslySetInnerHTML / iframe-srcdoc usage in src/ is a regression of
 * that invariant — this test fails until the offender is removed or routed
 * through the sanitizer. (Strings are concatenated so this test file can
 * never match itself.)
 */

const BANNED = [
  "dangerouslySet" + "InnerHTML",
  ".inner" + "HTML",
  ".outer" + "HTML",
  "insertAdjacent" + "HTML",
  "document." + "write",
  "srcdoc",
];

const SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === "__tests__" || entry === "node_modules" || entry === ".next") continue;
      files.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry)) {
      files.push(full);
    }
  }
  return files;
}

describe("no raw HTML-script sinks in app code (D2-4)", () => {
  it("src/ contains no innerHTML / insertAdjacentHTML / document.write sinks", () => {
    const violations: string[] = [];
    for (const file of collectSourceFiles(SRC_DIR)) {
      const content = readFileSync(file, "utf8");
      for (const banned of BANNED) {
        if (content.includes(banned)) {
          violations.push(`${relative(SRC_DIR, file)}: ${banned}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
