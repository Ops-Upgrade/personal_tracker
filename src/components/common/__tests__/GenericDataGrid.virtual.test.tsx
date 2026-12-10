// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import GenericDataGrid from "../GenericDataGrid";

/**
 * D2-1 perf smoke test: a 5,000-row grid must render only the visible
 * window of rows (plus overscan), keep its full reserved scroll height,
 * and shift its window as the page scrolls — all under a generous time
 * budget so the "render 5k rows" gate stays meaningful on slow CI.
 */

interface Row {
  id: string;
  name: string;
}

const COLUMNS = [
  {
    key: "name",
    header: "Name",
    sizing: "flex" as const,
    token: { type: "text" as const, accessor: (r: Row) => r.name },
  },
];

const MANY_ITEMS: Row[] = Array.from({ length: 5000 }, (_, i) => ({
  id: `id-${i}`,
  name: `Item ${i}`,
}));

const originalOffsetHeight = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "offsetHeight",
);
const originalGetBoundingClientRect = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "getBoundingClientRect",
);
const originalScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");

let fakeScrollY = 0;

function mockLayoutMetrics() {
  // jsdom performs no layout: give the header/probe rows fixed heights so
  // the virtualization math has real measurements to work with.
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get(this: HTMLElement) {
      if (this.hasAttribute("data-vgrid-header")) return 30;
      if (this.hasAttribute("data-vgrid-probe")) return 34;
      return 0;
    },
  });
  // jsdom rects never move with the scroll position, so simulate a real
  // browser: the grid's document-space top tracks -scrollY.
  Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", {
    configurable: true,
    value(this: HTMLElement) {
      const top = this.hasAttribute("data-vgrid") ? -fakeScrollY : 0;
      return {
        top,
        bottom: top,
        left: 0,
        right: 0,
        width: 0,
        height: 0,
        x: 0,
        y: top,
        toJSON: () => ({}),
      };
    },
  });
  Object.defineProperty(window, "scrollY", {
    configurable: true,
    get: () => fakeScrollY,
    set: (value: number) => {
      fakeScrollY = value;
    },
  });
}

function restoreLayoutMetrics() {
  if (originalOffsetHeight) {
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", originalOffsetHeight);
  }
  if (originalGetBoundingClientRect) {
    Object.defineProperty(
      HTMLElement.prototype,
      "getBoundingClientRect",
      originalGetBoundingClientRect,
    );
  }
  if (originalScrollY) {
    Object.defineProperty(window, "scrollY", originalScrollY);
  }
  fakeScrollY = 0;
}

function renderedRowIndexes(): number[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-row-index]")).map(
    (el) => Number(el.getAttribute("data-row-index")),
  );
}

function gridElement(): HTMLElement {
  const grid = document.querySelector<HTMLElement>("[data-vgrid-header]")?.parentElement;
  if (!grid) throw new Error("grid not found");
  return grid;
}

describe("GenericDataGrid virtualization (D2-1)", () => {
  afterEach(() => {
    cleanup();
    restoreLayoutMetrics();
    vi.unstubAllGlobals();
  });

  it("renders only a windowed slice of 5,000 rows, reserves all tracks, and shifts on scroll", () => {
    mockLayoutMetrics();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});

    const startedAt = performance.now();
    const { container } = render(
      <GenericDataGrid items={MANY_ITEMS} columns={COLUMNS} getItemKey={(r) => r.id} />,
    );
    const renderMs = performance.now() - startedAt;

    // Smoke budget: virtualized, this is tens of ms even in jsdom.
    expect(renderMs).toBeLessThan(3000);

    // Only the visible window + overscan exists in the DOM — nowhere near 5,000.
    const initial = renderedRowIndexes();
    expect(initial.length).toBeGreaterThan(0);
    expect(initial.length).toBeLessThan(60);
    expect(initial[0]).toBe(0);

    // The full scroll height is preserved by the reserved grid tracks.
    expect(gridElement().style.gridTemplateRows).toContain("repeat(5000");

    // Deep scroll moves the window; rows near the top leave the DOM.
    fakeScrollY = 42000;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });

    const afterScroll = renderedRowIndexes();
    expect(afterScroll.length).toBeLessThan(60);
    expect(afterScroll[0]).toBeGreaterThan(900);
    expect(afterScroll.includes(0)).toBe(false);

    // Probe marker travels with the first rendered row (measurement input).
    expect(container.querySelector("[data-vgrid-probe]")).not.toBeNull();
  });

  it("stays unvirtualized below the threshold (every row rendered)", () => {
    mockLayoutMetrics();
    const items = MANY_ITEMS.slice(0, 50);
    const { container } = render(
      <GenericDataGrid items={items} columns={COLUMNS} getItemKey={(r) => r.id} />,
    );
    expect(renderedRowIndexes()).toHaveLength(50);
    expect(container.querySelector("[data-vgrid-probe]")).toBeNull();
  });
});
