// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { sanitizeTiptapHtml } from "@/lib/sanitizeHtml";

describe("sanitizeTiptapHtml (D2-4 DOMPurify allowlist wrapper)", () => {
  it("keeps the richtext constructs the editor actually produces", () => {
    const html =
      '<p><strong>Bold</strong> and <em>italic</em>, <mark>highlighted</mark>.</p>' +
      '<ul><li>one</li><li>two</li></ul>' +
      '<p><span style="font-size: 1.25rem">big</span></p>';
    const out = sanitizeTiptapHtml(html);
    expect(out).toContain("<strong>Bold</strong>");
    expect(out).toContain("<em>italic</em>");
    expect(out).toContain("<mark>highlighted</mark>");
    expect(out).toContain("<ul><li>one</li><li>two</li></ul>");
    expect(out).toContain('style="font-size: 1.25rem"');
  });

  it("strips scripts, event handlers, javascript: URLs and foreign content", () => {
    const html =
      '<p>safe</p><script>alert(1)</script>' +
      '<img src="x" onerror="alert(2)">' +
      '<a href="javascript:alert(3)">link</a>' +
      '<iframe srcdoc="<script>alert(4)</script>"></iframe>' +
      "<svg><script>alert(5)</script></svg>";
    const out = sanitizeTiptapHtml(html);
    expect(out).not.toContain("<script");
    expect(out).not.toContain("onerror");
    expect(out).not.toContain("javascript:");
    expect(out).not.toContain("<iframe");
    expect(out).not.toContain("<svg");
    expect(out).toContain("safe");
  });

  it("drops tags outside the editor allowlist (video, form, input)", () => {
    const html =
      "<p>text</p><video src='x'></video><form><input name='a'></form>";
    const out = sanitizeTiptapHtml(html);
    expect(out).not.toContain("<video");
    expect(out).not.toContain("<form");
    expect(out).not.toContain("<input");
    expect(out).toContain("text");
  });

  it("returns an empty string without a window (server side)", () => {
    expect(sanitizeTiptapHtml("")).toBe("");
  });
});
