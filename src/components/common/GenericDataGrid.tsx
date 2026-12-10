"use client";

import { useRef, type ReactNode } from "react";
import type { ColumnDef, ColumnToken, TextColor } from "./GenericViewPage";
import SortableHeader from "./SortableHeader";
import { useVirtualRows } from "@/hooks/useVirtualRows";
import type { SortState } from "./SortableHeader";
import PriorityBadge from "./PriorityBadge";
import { PaperClipIcon } from "./Icons";
import { formatShortDate } from "@/lib/format";
import { stripHtml } from "@/lib/viewHelpers";

// ── Types ──

/** Bulk-selection wiring for the checkbox track. */
export interface GridSelection {
  selectedKeys: Set<string>;
  onToggle: (key: string, checked: boolean) => void;
  onSelectAll: (checked: boolean) => void;
  itemsLength: number;
}

export interface GenericDataGridProps<T, C extends string = string> {
  /** Items to render. When empty, shows the empty message. */
  items: T[];
  /** Column definitions (header + render + optional sort). */
  columns: ColumnDef<T, C>[];
  /** Stable unique key for each item. */
  getItemKey: (item: T) => string;

  /** Message shown when items is empty. */
  emptyMessage?: string;
  /** Optional secondary message below the empty message. */
  emptySubMessage?: string;

  // ── Sorting (inherited from GenericViewPage) ──
  /** Current sort state. When not provided, column headers render as plain text. */
  sortState?: SortState<C> | null;
  /** Called when a sortable header is clicked. */
  onSortChange?: (next: SortState<C>) => void;

  // ── Row interaction ──
  /** When set, the entire row becomes clickable. */
  onRowClick?: (item: T) => void;
  /** Additional CSS class per row. Static string or per-item callback. */
  rowClassName?: string | ((item: T) => string);
  /** Per-row action button rendered at the end of each row (e.g. "Complete"). */
  rowAction?: (item: T) => ReactNode;
  /** Per-row CSS class modifier (e.g. priority-colored left border). */
  getItemClassName?: (item: T) => string;

  /** When provided, prepends a checkbox track (header select-all + row checkboxes). */
  selection?: GridSelection;

  // ── Windowed-row virtualization (D2-1) ──
  /**
   * Once `items.length` reaches this count, only the visible slice of rows
   * is rendered (plus overscan). Unrendered rows keep their grid tracks
   * reserved, so scroll height and subgrid alignment are unchanged.
   * Default 100 — below that, rendering every row is cheaper than
   * windowing. Set to a very large number to disable.
   */
  virtualizeThreshold?: number;
  /** Extra rows rendered beyond the visible window on each side. Default 6. */
  virtualOverscan?: number;
}

// ── Helpers ──

/** Preset text colour tokens mapped by the declarative token engine. */
export const TEXT_COLOR_CLASSES: Record<TextColor, string> = {
  strong: "font-medium text-zinc-800 dark:text-zinc-100",
  plain: "text-zinc-700 dark:text-zinc-200",
  muted: "text-zinc-600 dark:text-zinc-300",
  faint: "text-zinc-500 dark:text-zinc-400",
};

/**
 * Renders a declarative cell token into DOM — the only cell-rendering path
 * GenericViewPage consumers use. Columns carrying a legacy JSX `render`
 * function (widgets not yet migrated) bypass this engine entirely.
 */
export function renderTokenCell<T>(token: ColumnToken<T>, item: T): ReactNode {
  switch (token.type) {
    case "text": {
      const value = token.accessor(item);
      if (value === null || value === undefined || value === "") {
        return <span className="text-zinc-400">—</span>;
      }
      const display =
        typeof value === "number" && token.localeFormat
          ? value.toLocaleString(token.localeFormat)
          : value;
      return (
        <span
          className={`${TEXT_COLOR_CLASSES[token.color ?? "muted"]} ${
            token.capitalize ? "capitalize" : ""
          } ${token.size === "xs" ? "text-xs" : ""} ${token.className ?? ""}`}
        >
          {token.prefix ?? ""}
          {display}
        </span>
      );
    }
    case "date":
      return (
        <span className={token.className ?? "text-zinc-600 dark:text-zinc-300"}>
          {formatShortDate(token.accessor(item) ?? null)}
        </span>
      );
    case "richtext": {
      const plain = stripHtml(token.accessor(item) ?? "");
      return (
        <span className={token.className ?? "text-zinc-500 dark:text-zinc-400"}>
          {plain || "—"}
        </span>
      );
    }
    case "badge": {
      const priority = token.accessor(item);
      return priority ? (
        <PriorityBadge priority={priority} />
      ) : (
        <span className="text-zinc-400">—</span>
      );
    }
    case "files": {
      const count = token.getCount(item);
      return count > 0 ? (
        <span
          className={`inline-flex items-center justify-center gap-1 ${token.iconColorClass}`}
          title={`${count} document(s) attached`}
        >
          <PaperClipIcon className="h-4 w-4" />
          <span className={token.countClass ?? "text-zinc-600 dark:text-zinc-300"}>
            ({count})
          </span>
        </span>
      ) : (
        <span className="text-zinc-400">—</span>
      );
    }
    case "boolean": {
      const value = token.accessor(item);
      return (
        <span
          className={`text-[10px] sm:text-xs ${
            value ? token.trueColorClass : token.falseColorClass
          }`}
        >
          {value ? token.trueLabel : token.falseLabel ?? token.trueLabel}
        </span>
      );
    }
  }
}

/**
 * Builds a shared `grid-template-columns` value from the column definitions,
 * plus a trailing `max-content` track when a per-row action is rendered.
 *
 * - `"fixed"` → `minmax(max-content, var(--fixed-expand))`: sized to its
 *   content on mobile (badges, dates, actions never clip — `0fr` means no
 *   growth) and expanded by one `fr` share from the `md` breakpoint up, so
 *   leftover space spreads evenly between every column instead of pooling
 *   in the flex tracks.
 * - `"flex"`  → `minmax(6rem, weightFr)`: never shrinks below a readable
 *   minimum so text stays visible on narrow screens (CSS ellipsis
 *   truncates), grows by `weight` shares of the leftover space.
 *
 * The same template is applied once on the outer grid; the header and every
 * row are subgrids, so all tracks are sized across the full column at once —
 * header/row alignment holds at any viewport width with no breakpoint math.
 */
function buildGridTemplate<T>(
  columns: ColumnDef<T>[],
  hasAction: boolean,
  hasSelection: boolean,
): string {
  const tracks = columns.map((col) => {
    const weight = col.weight ?? 1;
    if (col.sizing === "fixed") {
      return "minmax(max-content, var(--fixed-expand))";
    }
    return `minmax(6rem, ${weight}fr)`;
  });
  if (hasSelection) tracks.unshift("max-content");
  if (hasAction) tracks.push("max-content");
  return tracks.join(" ");
}

const HEADER_CLASSES =
  "text-xs font-semibold text-zinc-500 uppercase tracking-wider";

const getAlignClass = (align?: "left" | "center" | "right"): string => {
  if (align === "center") return "justify-center text-center";
  if (align === "right") return "justify-end text-right";
  return "justify-start text-left";
};

// ── Component ──

/**
 * Unified data grid with auto-sizing CSS Grid tracks and subgrid alignment.
 *
 * One outer grid defines `grid-template-columns` from the ColumnDefs; the
 * column header and each item row are `grid-template-columns: subgrid`
 * children spanning all tracks. Track sizing is therefore computed across
 * every row at once, so headers and cells can never drift apart — and
 * `max-content` tracks guarantee fixed columns (badges, dates, actions)
 * always fit their content instead of overflowing at narrow widths.
 *
 * Used by: GenericViewPage (all/months/priority views), GenericDomainPage
 * (dashboard grids), GenericCompletedBox.
 */
export default function GenericDataGrid<T, C extends string = string>({
  items,
  columns,
  getItemKey,
  emptyMessage = "No items.",
  emptySubMessage,
  sortState,
  onSortChange,
  onRowClick,
  rowClassName,
  rowAction,
  getItemClassName,
  selection,
  virtualizeThreshold = 100,
  virtualOverscan = 6,
}: GenericDataGridProps<T, C>) {
  const resolveRowClass = (item: T): string => {
    if (typeof rowClassName === "function") return rowClassName(item);
    return rowClassName ?? "";
  };

  // ── Windowed-row virtualization (D2-1) ──
  // The hook measures header/row heights from live DOM and returns the
  // visible window. Row heights are uniform (single-line truncating cells),
  // so the whole window derives from scroll arithmetic — see useVirtualRows.
  const gridRef = useRef<HTMLDivElement>(null);
  const virtualize = items.length >= virtualizeThreshold;
  const { start, end, metrics } = useVirtualRows({
    count: items.length,
    gridRef,
    enabled: virtualize,
    overscan: virtualOverscan,
  });
  // Pre-measurement estimate so a huge list's first frame is already windowed.
  const rowMetrics = metrics ?? { headerHeight: 36, rowHeight: 40, rowGap: 8 };

  if (items.length === 0) {
    return (
      <div className="px-2 py-3 text-sm text-zinc-500 dark:text-zinc-400">
        <p>{emptyMessage}</p>
        {emptySubMessage && (
          <p className="mt-1 text-xs">{emptySubMessage}</p>
        )}
      </div>
    );
  }

  const template = buildGridTemplate(columns, !!rowAction, !!selection);

  return (
    <div className="w-full overflow-x-auto pb-2 -mb-2">
      <div
        ref={gridRef}
        data-vgrid
        className="grid items-stretch w-full min-w-0"
      style={{
        gridTemplateColumns: template,
        columnGap: "0.5rem",
        rowGap: "0.5rem",
        // Virtualized mode: reserve one fixed track per row (including
        // unrendered ones) so the grid keeps its full scroll height and
        // rows sit in the right tracks via explicit grid-row placement.
        ...(virtualize
          ? {
              gridTemplateRows: `${rowMetrics.headerHeight}px repeat(${items.length}, ${rowMetrics.rowHeight}px)`,
            }
          : {}),
      }}
    >
      {/* Column headers — one subgrid row spanning all tracks */}
      <div
        data-vgrid-header
        className="group col-span-full grid grid-cols-subgrid items-center gap-x-2 border-b border-zinc-200 px-2 pb-2 pl-[3px] dark:border-zinc-700"
        style={{ gridTemplateColumns: "subgrid" }}
      >
        {selection && (
          <div className="flex items-center justify-center">
            <input
              type="checkbox"
              checked={
                selection.itemsLength > 0 &&
                selection.selectedKeys.size === selection.itemsLength
              }
              onChange={(e) => selection.onSelectAll(e.target.checked)}
              className={`h-4 w-4 cursor-pointer rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100 dark:focus:ring-zinc-100 transition-opacity ${
                selection.selectedKeys.size > 0
                  ? "opacity-100"
                  : "opacity-100 md:opacity-0 md:group-hover:opacity-100"
              }`}
              aria-label="Select all rows"
            />
          </div>
        )}
        {columns.map((col) => {
          const alignClass = getAlignClass(col.align);
          if (col.sortColumn && sortState !== undefined && onSortChange) {
            return (
              <div key={col.key} className={`min-w-0 truncate ${alignClass}`}>
                <SortableHeader
                  as="div"
                  column={col.sortColumn}
                  label={col.header}
                  sortState={sortState}
                  onSort={onSortChange}
                  align={col.align}
                />
              </div>
            );
          }
          return (
            <div
              key={col.key}
              className={`flex items-center min-w-0 ${HEADER_CLASSES} ${alignClass}`}
              title={col.header}
            >
              <span className="truncate">{col.header}</span>
            </div>
          );
        })}
        {/* Placeholder cell so the header spans the row-action track too. */}
        {rowAction && <div aria-hidden="true" />}
      </div>

      {/* Item rows — each is a subgrid row spanning all tracks. In
          virtualized mode only the [start, end) window renders; explicit
          grid-row placement keeps every row in its reserved track. */}
      {(virtualize ? items.slice(start, end) : items).map((item, sliceIndex) => {
        const i = virtualize ? start + sliceIndex : sliceIndex;
        const extraClass =
          resolveRowClass(item) +
          (getItemClassName ? ` ${getItemClassName(item)}` : "");
        const clickable = !!onRowClick;
        return (
          <div
            key={getItemKey(item) || i}
            data-row-index={i}
            {...(virtualize && sliceIndex === 0 ? { "data-vgrid-probe": "" } : {})}
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            onClick={clickable ? () => onRowClick!(item) : undefined}
            onKeyDown={
              clickable
                ? (e: React.KeyboardEvent) => {
                  // Ignore events bubbling from inner controls (e.g. rowAction
                  // buttons) so activating them doesn't also trigger the row.
                  if ((e.target as HTMLElement).closest("button, a, input, select, textarea")) {
                    return;
                  }
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onRowClick!(item);
                  }
                }
                : undefined
            }
            className={`group col-span-full grid grid-cols-subgrid items-center gap-x-2 rounded-md border border-zinc-200 px-2 py-1.5 text-left text-sm transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800/60 ${clickable ? "cursor-pointer" : ""
              } ${extraClass}`}
            style={{
              gridTemplateColumns: "subgrid",
              // Header sits in track 1; data row i sits in track i + 2.
              ...(virtualize ? { gridRowStart: i + 2 } : {}),
            }}
          >
            {selection && (
              <div className="flex items-center justify-center">
                <input
                  type="checkbox"
                  checked={selection.selectedKeys.has(getItemKey(item))}
                  onChange={(e) =>
                    selection.onToggle(getItemKey(item), e.target.checked)
                  }
                  onClick={(e) => e.stopPropagation()}
                  className={`h-4 w-4 cursor-pointer rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100 dark:focus:ring-zinc-100 transition-opacity ${
                    selection.selectedKeys.has(getItemKey(item))
                      ? "opacity-100"
                      : "opacity-100 md:opacity-0 md:group-hover:opacity-100"
                  }`}
                  aria-label={`Select row ${getItemKey(item)}`}
                />
              </div>
            )}
            {columns.map((col) => {
              const alignClass = col.align ? `text-${col.align}` : "";
              const content = col.render
                ? col.render(item)
                : col.token
                  ? renderTokenCell(col.token, item)
                  : null;
              const isTruncating = col.sizing !== "fixed";
              return (
                <div
                  key={col.key}
                  className={isTruncating ? `min-w-0 ${alignClass}` : `whitespace-nowrap ${alignClass}`}
                >
                  {isTruncating ? (
                    <div className="w-full truncate">{content}</div>
                  ) : (
                    content
                  )}
                </div>
              );
            })}
            {rowAction && rowAction(item)}
          </div>
        );
      })}
      </div>
    </div>
  );
}
