import { describe, expect, it } from "vitest";
import { computeVirtualRange, MIN_VIRTUAL_WINDOW } from "@/lib/virtualRange";

const BASE = {
  scrollTop: 0,
  viewportHeight: 800,
  gridOffset: 0,
  headerHeight: 30,
  rowGap: 8,
  rowHeight: 34,
  count: 1000,
  overscan: 6,
};

describe("computeVirtualRange", () => {
  it("returns the visible window plus overscan around the scroll position", () => {
    const range = computeVirtualRange(BASE);
    // stride 42; first row top = 30 + 8 = 38
    expect(range.start).toBe(0);
    // ceil((0 + 800 - 38) / 42) = 19 visible rows + 6 overscan
    expect(range.end).toBe(25);
  });

  it("moves the window as the container scrolls", () => {
    const range = computeVirtualRange({ ...BASE, scrollTop: 4200 });
    // (4200 - 38) / 42 = 99.1 → start 99 - 6 = 93
    expect(range.start).toBe(93);
    expect(range.end).toBeGreaterThan(range.start);
  });

  it("clamps overscan at the top of the list", () => {
    const range = computeVirtualRange({ ...BASE, scrollTop: 0 });
    expect(range.start).toBe(0);
  });

  it("clamps the window at the end of the list", () => {
    const range = computeVirtualRange({ ...BASE, scrollTop: 1_000_000 });
    expect(range.end).toBe(BASE.count);
    expect(range.start).toBe(BASE.count - MIN_VIRTUAL_WINDOW);
  });

  it("renders a minimal window under a zero viewport (degenerate measurements)", () => {
    const range = computeVirtualRange({ ...BASE, viewportHeight: 0 });
    expect(range.end - range.start).toBeGreaterThanOrEqual(MIN_VIRTUAL_WINDOW);
    expect(range.end).toBeLessThanOrEqual(BASE.count);
  });

  it("returns an empty range for an empty list", () => {
    const range = computeVirtualRange({ ...BASE, count: 0 });
    expect(range).toEqual({ start: 0, end: 0 });
  });

  it("accounts for content above the grid (gridOffset)", () => {
    const atGrid = computeVirtualRange({ ...BASE, gridOffset: 400, scrollTop: 400 });
    const noOffset = computeVirtualRange({ ...BASE, scrollTop: 0 });
    expect(atGrid.start).toBe(noOffset.start);
    expect(atGrid.end).toBe(noOffset.end);
  });
});
