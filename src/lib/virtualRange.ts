/**
 * Pure windowing math for virtualized grids (D2-1).
 *
 * Rows are uniform-height (single-line cells, fixed row gap), so the
 * visible slice can be derived arithmetically from the scroll position —
 * no per-row measurement. Kept pure so the math is unit-testable without a
 * DOM, and so the hook and the grid can never disagree on what "visible"
 * means.
 */

export interface VirtualRangeInput {
  /** Scroll position of the scroll container (window.scrollY for window scrolling). */
  scrollTop: number;
  /** Visible height of the scroll container (window.innerHeight for window scrolling). */
  viewportHeight: number;
  /** Distance from the top of the scrollable content to the top of the grid. */
  gridOffset: number;
  /** Height of the header row track, in px. */
  headerHeight: number;
  /** Vertical gap between grid rows, in px. */
  rowGap: number;
  /** Uniform height of one data row, in px. */
  rowHeight: number;
  /** Total number of data rows. */
  count: number;
  /** Extra rows rendered beyond the visible window on each side. */
  overscan: number;
}

export interface VirtualRange {
  /** Index of the first rendered row (inclusive). */
  start: number;
  /** Index after the last rendered row (exclusive). */
  end: number;
}

/**
 * Minimum window rendered even under degenerate measurements (zero viewport,
 * unmeasured rows) so a grid never renders nothing while sizes settle.
 */
export const MIN_VIRTUAL_WINDOW = 20;

/**
 * Compute the [start, end) slice of rows to render.
 *
 * Data row i sits at `firstRowTop + i * stride` where
 * `stride = rowHeight + rowGap` and `firstRowTop = gridOffset +
 * headerHeight + rowGap` (the header occupies the first grid track).
 */
export function computeVirtualRange(input: VirtualRangeInput): VirtualRange {
  const {
    scrollTop,
    viewportHeight,
    gridOffset,
    headerHeight,
    rowGap,
    rowHeight,
    count,
    overscan,
  } = input;

  if (count <= 0) return { start: 0, end: 0 };

  const stride = Math.max(1, rowHeight + rowGap);
  const firstRowTop = gridOffset + headerHeight + rowGap;

  let start = Math.floor((scrollTop - firstRowTop) / stride) - overscan;
  let end = Math.ceil((scrollTop + viewportHeight - firstRowTop) / stride) + overscan;

  start = Math.max(0, start);
  end = Math.min(count, end);

  // Degenerate cases (zero viewport, scrolled past the end, unmeasured
  // rows): always render at least a minimal window of real rows.
  if (end - start < MIN_VIRTUAL_WINDOW) {
    end = Math.min(count, start + MIN_VIRTUAL_WINDOW);
  }
  if (start >= count) {
    start = Math.max(0, count - MIN_VIRTUAL_WINDOW);
    end = count;
  }

  return { start, end };
}
