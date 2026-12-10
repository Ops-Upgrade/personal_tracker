import createDOMPurify from "dompurify";

/**
 * DOMPurify allowlist wrapper — the ONLY sanctioned way to render
 * Tiptap-sourced HTML as HTML (D2-4).
 *
 * Today no code path renders richtext as HTML: editor state stays inside
 * the editor and table cells go through stripHtml(). This wrapper is
 * exercised by tests only — it exists so any FUTURE HTML-rendering path has
 * a vetted, tested sanitizer to call. `src/lib/__tests__/htmlSinks.test.ts`
 * pins the complementary invariant: no raw HTML-script sinks anywhere in
 * app code.
 *
 * The allowlist mirrors RichTextEditor's registered extensions (lists,
 * bold/italic, highlight, text-align, font-size inline styles) and nothing
 * more. DOMPurify additionally strips event-handler attributes,
 * javascript: URLs and SVG/MathML payloads by default. When Trusted Types
 * are enforced in the browser, DOMPurify returns a TrustedHTML — which is
 * also why this wrapper (not raw assignment) is the future render path.
 *
 * Returns "" server-side (no window) — callers are client components.
 */
export function sanitizeTiptapHtml(html: string): string {
  if (typeof window === "undefined") return "";
  const purify = createDOMPurify(window);
  return purify.sanitize(html, {
    ALLOWED_TAGS: [
      "p",
      "br",
      "strong",
      "b",
      "em",
      "i",
      "u",
      "s",
      "ul",
      "ol",
      "li",
      "mark",
      "span",
    ],
    ALLOWED_ATTR: ["style", "data-text-align"],
    FORBID_TAGS: ["script", "style", "iframe", "form", "input", "object", "embed", "svg", "math"],
    FORBID_ATTR: ["onerror", "onload", "onclick"],
    ALLOW_DATA_ATTR: false,
  });
}
