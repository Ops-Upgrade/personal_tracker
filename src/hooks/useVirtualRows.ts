"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  computeVirtualRange,
  MIN_VIRTUAL_WINDOW,
  type VirtualRange,
} from "@/lib/virtualRange";

/**
 * Windowed-row virtualization for GenericDataGrid (D2-1).
 *
 * Renders only the visible slice of a uniform-height row list plus a small
 * overscan. The grid keeps its scroll container contract: the nearest
 * ancestor that actually scrolls vertically is discovered at runtime, with
 * the window as the fallback — no new props/refs required from consumers.
 *
 * Row geometry is measured from live DOM (header row + first rendered data
 * row) so font/zoom differences can never skew the math; until the first
 * successful measurement an estimate window is used, so a huge list never
 * renders fully even on its first frame.
 */

export interface VirtualMetrics {
  /** Height of the header row track, px. */
  headerHeight: number;
  /** Uniform height of one data row, px. */
  rowHeight: number;
  /** Vertical gap between grid rows, px. */
  rowGap: number;
}

export interface UseVirtualRowsOptions {
  /** Total number of data rows in the grid. */
  count: number;
  /** Ref to the grid element whose rows are being windowed. */
  gridRef: React.RefObject<HTMLDivElement | null>;
  /** Extra rows rendered beyond the visible window on each side. Default 6. */
  overscan?: number;
  /** When false, returns the full range and performs no work. */
  enabled?: boolean;
}

export interface VirtualRowsState {
  /** First rendered row index (inclusive). */
  start: number;
  /** Index after the last rendered row (exclusive). */
  end: number;
  /** Measured row geometry; null until the first successful measurement. */
  metrics: VirtualMetrics | null;
}

/** Pre-measurement estimate so the first frame of a huge list is already windowed. */
const ESTIMATE_METRICS: VirtualMetrics = {
  headerHeight: 36,
  rowHeight: 40,
  rowGap: 8,
};

/**
 * Walk up from the grid to the nearest ancestor that actually scrolls
 * vertically. Returns null when the page itself is the scroller.
 *
 * Must verify REAL scrollability (`scrollHeight > clientHeight`), not just
 * the computed overflow value: `overflow-x: auto` computes `overflow-y` to
 * `auto` too, so an unclipped horizontal wrapper would otherwise be picked.
 */
export function findScrollParent(element: HTMLElement | null): HTMLElement | null {
  let node = element?.parentElement ?? null;
  while (node && node !== document.body) {
    const overflowY = window.getComputedStyle(node).overflowY;
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      node.scrollHeight > node.clientHeight + 1
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

function sameMetrics(a: VirtualMetrics, b: VirtualMetrics): boolean {
  return (
    Math.abs(a.headerHeight - b.headerHeight) <= 1 &&
    Math.abs(a.rowHeight - b.rowHeight) <= 1 &&
    Math.abs(a.rowGap - b.rowGap) <= 1
  );
}

export function useVirtualRows({
  count,
  gridRef,
  overscan = 6,
  enabled = true,
}: UseVirtualRowsOptions): VirtualRowsState {
  const [metrics, setMetrics] = useState<VirtualMetrics | null>(null);
  const [range, setRange] = useState<VirtualRange>({
    start: 0,
    end: Math.min(count, MIN_VIRTUAL_WINDOW),
  });
  const metricsRef = useRef<VirtualMetrics | null>(null);
  const scrollParentRef = useRef<HTMLElement | Window | null>(null);
  const parentFoundRef = useRef(false);
  const rafRef = useRef(0);

  /**
   * Measure header + first-rendered-row heights and the grid's row gap.
   * Returns null while sizes are unavailable (hidden tile, zero-viewport
   * jsdom) — callers fall back to the last known or estimated metrics.
   */
  const measure = useCallback((): VirtualMetrics | null => {
    const grid = gridRef.current;
    if (!grid) return null;
    const header = grid.querySelector<HTMLElement>("[data-vgrid-header]");
    const probe = grid.querySelector<HTMLElement>("[data-vgrid-probe]");
    const gapRaw = window.getComputedStyle(grid).rowGap;
    const rowGap = Number.parseFloat(gapRaw) || ESTIMATE_METRICS.rowGap;
    const headerHeight = header?.offsetHeight ?? 0;
    const rowHeight = probe?.offsetHeight ?? 0;
    if (headerHeight <= 0 || rowHeight <= 0) return null;
    return { headerHeight, rowHeight, rowGap };
  }, [gridRef]);

  const compute = useCallback(() => {
    if (!enabled) return;
    const grid = gridRef.current;
    if (!grid) return;

    const measured = measure();
    if (measured) {
      if (!metricsRef.current || !sameMetrics(metricsRef.current, measured)) {
        metricsRef.current = measured;
        setMetrics(measured);
      }
    }

    if (!parentFoundRef.current) {
      scrollParentRef.current = findScrollParent(grid) ?? window;
      parentFoundRef.current = true;
    }
    const scroller = scrollParentRef.current;

    let scrollTop: number;
    let viewportHeight: number;
    let gridOffset: number;
    const rect = grid.getBoundingClientRect();
    if (scroller instanceof HTMLElement) {
      const scrollerRect = scroller.getBoundingClientRect();
      scrollTop = scroller.scrollTop;
      viewportHeight = scroller.clientHeight;
      gridOffset = rect.top - scrollerRect.top + scroller.scrollTop;
    } else {
      scrollTop = window.scrollY;
      viewportHeight = window.innerHeight;
      gridOffset = rect.top + window.scrollY;
    }

    const m = metricsRef.current ?? ESTIMATE_METRICS;
    setRange(
      computeVirtualRange({
        scrollTop,
        viewportHeight,
        gridOffset,
        headerHeight: m.headerHeight,
        rowGap: m.rowGap,
        rowHeight: m.rowHeight,
        count,
        overscan,
      }),
    );
  }, [enabled, gridRef, measure, count, overscan]);

  const scheduleCompute = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(compute);
  }, [compute]);

  // Attach scroll/resize/observation once; recompute whenever the row count
  // changes (filters, sorting, load-more).
  useEffect(() => {
    if (!enabled) return;

    compute();
    const grid = gridRef.current;
    const scroller = scrollParentRef.current;

    // The window is always a target (window scrolling OR a scroll container
    // whose size follows the viewport); the discovered element is an extra
    // target when the grid scrolls inside a box.
    const targets: Array<HTMLElement | Window> = [window];
    if (scroller instanceof HTMLElement) targets.push(scroller);
    for (const target of targets) target.addEventListener("scroll", scheduleCompute);
    window.addEventListener("resize", scheduleCompute);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(scheduleCompute);
      if (scroller instanceof HTMLElement) resizeObserver.observe(scroller);
      if (grid) resizeObserver.observe(grid);
    }

    return () => {
      cancelAnimationFrame(rafRef.current);
      for (const target of targets) target.removeEventListener("scroll", scheduleCompute);
      window.removeEventListener("resize", scheduleCompute);
      resizeObserver?.disconnect();
    };
  }, [enabled, gridRef, compute, scheduleCompute, count]);

  if (!enabled) return { start: 0, end: count, metrics };
  return { start: range.start, end: range.end, metrics };
}
