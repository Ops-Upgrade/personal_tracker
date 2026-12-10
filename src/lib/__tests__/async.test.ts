import { describe, expect, it, vi } from "vitest";
import { mapWithConcurrency } from "@/lib/async";

describe("mapWithConcurrency", () => {
  it("preserves input order regardless of completion order", async () => {
    const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const results = await mapWithConcurrency([0, 1, 2, 3, 4], 5, async (n) => {
      await delay(20 - n * 4); // later items finish first
      return n * 10;
    });
    expect(results).toEqual([0, 10, 20, 30, 40]);
  });

  it("never runs more than the concurrency limit at once", async () => {
    let active = 0;
    let peak = 0;
    const items = Array.from({ length: 12 }, (_, i) => i);
    await mapWithConcurrency(items, 4, async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
    });
    expect(peak).toBeLessThanOrEqual(4);
    expect(peak).toBeGreaterThan(1); // actually concurrent
  });

  it("runs every item exactly once", async () => {
    const fn = vi.fn(async (n: number) => n);
    await mapWithConcurrency([1, 2, 3], 2, fn);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("rejects on the first failure", async () => {
    await expect(
      mapWithConcurrency([1, 2, 3, 4], 2, async (n) => {
        if (n === 3) throw new Error("boom");
        return n;
      }),
    ).rejects.toThrow("boom");
  });

  it("handles empty input", async () => {
    await expect(mapWithConcurrency([], 6, async () => 1)).resolves.toEqual([]);
  });
});
