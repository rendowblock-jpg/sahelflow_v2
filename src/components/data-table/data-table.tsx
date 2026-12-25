"use client";

import * as React from "react";
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type Row,
  type RowSelectionState,
  type SortingState,
  type Table,
} from "@tanstack/react-table";
import { useQueryStates } from "nuqs";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Loader2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/hooks/use-i18n";
import { useMobile } from "@/hooks/use-mobile";
import { useUiDensity } from "@/hooks/use-ui-density";
import { cn } from "@/lib/utils";
import type { UiDensity } from "@/stores/ui-store";

import { mapColumnsToCard, type CardColumnMeta } from "./card-layout";
import { DataTableCards } from "./data-table-cards";

const DENSITY_CLASSES: Record<UiDensity, { cell: string; head: string }> = {
  compact: { cell: "px-3 py-1.5", head: "px-3 py-2" },
  comfortable: { cell: "px-3 py-2.5", head: "px-3 py-2.5" },
};

const sortParser = {
  parse: (value: string | null) => value ?? "",
  serialize: (value: string) => value || "",
};
const pageParser = {
  parse: (value: string | null) =>
    value ? Math.max(1, Number.parseInt(value, 10) || 1) : 1,
  serialize: (value: number) => String(value),
};

export interface DataTablePagination {
  page: number;
  pageSize: number;
  total?: number;
  hasNextPage?: boolean;
  onPageChange: (page: number) => void;
  isLoading?: boolean;
  /**
   * When true, URL sort changes are part of the server query contract and the
   * table must not locally reorder one page as though it sorted the dataset.
   */
  serverSort?: boolean;
  /** Authoritative normalized server sort, for example `createdAt.desc`. */
  sort?: string;
}

/**
 * What a bulk action may do to the selection once it has run: keep only the rows that need another look (for example
 * the ones a batch could not change), or empty it. Ids that are not on the current page are ignored.
 */
export interface BulkControls {
  select: (ids: readonly string[]) => void;
  clear: () => void;
}

export interface BulkAction {
  label: string;
  onClick: (selectedIds: string[], controls: BulkControls) => void;
  variant?: "default" | "outline" | "destructive";
  icon?: React.ComponentType<{ className?: string }>;
  disabled?: boolean;
}

declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData, TValue> {
    hideOn?: "sm" | "md" | "lg" | "xl" | "2xl";
    align?: "start" | "center" | "end";
    width?: string;
    /** Long-text columns: wrap instead of the global whitespace-nowrap. */
    wrap?: boolean;
    /** Where this column goes on a phone card. Absent: a field (the first column is the title). */
    mobile?: CardColumnMeta;
  }
  interface TableMeta<TData> {
    /** The accessible name of a row's selection checkbox (the table keeps no copy of its own for it). */
    getRowLabel?: (row: TData) => string;
  }
}

interface DataTableProps<TData> {
  columns: ColumnDef<TData, unknown>[];
  data: TData[];
  isLoading?: boolean;
  pagination?: DataTablePagination;
  onRowClick?: (row: TData) => void;
  /** Optional keyboard-focused row ID to highlight in desktop table mode. */
  activeRowId?: string | null;
  bulkActions?: BulkAction[];
  emptyState?: React.ReactNode;
  getRowId?: (row: TData) => string;
  /** Names a row's selection checkbox, e.g. "Select order ORD-0012". Without it the generic label is used. */
  getRowLabel?: (row: TData) => string;
  /**
   * The rows are being reloaded: the TABLE dims, the bulk bar above it does not. A dimmed toolbar is still clickable
   * and its text drops below 4.5:1 (axe measured 2.39:1 on the bar's buttons during a reload).
   */
  refreshing?: boolean;
  showDensityToggle?: boolean;
  skeletonRows?: number;
  className?: string;
  /**
   * "auto" (default) renders the table from the md breakpoint up and one card per row below it; "table" and "cards"
   * force one. Exactly one layout is in the DOM at a time.
   */
  layout?: "auto" | "table" | "cards";
  /** The accessible name of the card list (the table has none today). */
  label?: string;
}

/**
 * SahelFlow operational table.
 *
 * This remains a semantic HTML table rather than pretending every list is an
 * ARIA grid. Sortable headers contain real buttons. A paginated table exposes
 * sort only when its backend declares a matching server contract; otherwise it
 * avoids the false impression that reordering one page sorted the complete set.
 * Row navigation remains a pointer convenience only; keyboard navigation belongs
 * to real labelled links rendered inside the row rather than focusable <tr>s.
 * Density comes from the same hydration-safe persisted authority as the shell and
 * Settings so table geometry cannot disagree during first client hydration.
 */
export function DataTable<TData>({
  columns,
  data,
  isLoading = false,
  pagination,
  onRowClick,
  activeRowId,
  bulkActions,
  emptyState,
  getRowId = (row) => (row as { id?: string }).id ?? "",
  getRowLabel,
  refreshing = false,
  showDensityToggle = false,
  skeletonRows = 8,
  className,
  layout = "auto",
  label,
}: DataTableProps<TData>) {
  const { t } = useI18n();
  const isPhone = useMobile();
  const cardLayout = layout === "cards" || (layout === "auto" && isPhone);
  const { density, setDensity } = useUiDensity();
  const [rowSelection, setRowSelection] = React.useState<RowSelectionState>({});
  const [sortUrl, setSortUrl] = useQueryStates(
    { sort: sortParser, page: pageParser },
    { shallow: true },
  );
  const effectiveSort = pagination?.serverSort
    ? (pagination.sort ?? sortUrl.sort)
    : sortUrl.sort;

  const sorting = React.useMemo<SortingState>(() => {
    if (!effectiveSort) return [];
    const [id, direction] = effectiveSort.split(".");
    if (!id) return [];
    return [{ id, desc: direction === "desc" }];
  }, [effectiveSort]);

  const sortingEnabled = pagination ? Boolean(pagination.serverSort) : true;
  const table = useReactTable({
    data,
    columns,
    state: { sorting, rowSelection },
    enableRowSelection: true,
    meta: { getRowLabel },
    enableSorting: sortingEnabled,
    enableSortingRemoval: !pagination?.serverSort,
    onRowSelectionChange: setRowSelection,
    onSortingChange: (updater) => {
      if (!sortingEnabled) return;
      const next = typeof updater === "function" ? updater(sorting) : updater;
      const first = next[0];
      const nextSort = first
        ? `${first.id}.${first.desc ? "desc" : "asc"}`
        : (pagination?.sort ?? "");
      setRowSelection({});
      void setSortUrl({ sort: nextSort, page: 1 });
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId,
    manualPagination: Boolean(pagination),
    manualSorting: Boolean(pagination?.serverSort),
  });

  const visibleIds = React.useMemo(
    () => new Set(data.map((row) => getRowId(row))),
    [data, getRowId],
  );
  const selectedIds = React.useMemo(
    () =>
      Object.keys(rowSelection).filter(
        (key) => rowSelection[key] && visibleIds.has(key),
      ),
    [rowSelection, visibleIds],
  );
  const bulkControls = React.useMemo<BulkControls>(
    () => ({
      select: (ids) =>
        setRowSelection(
          Object.fromEntries(ids.filter((id) => visibleIds.has(id)).map((id) => [id, true])),
        ),
      clear: () => setRowSelection({}),
    }),
    [visibleIds],
  );
  const dens = DENSITY_CLASSES[density];
  const cardPlan = React.useMemo(() => (cardLayout ? mapColumnsToCard(columns) : null), [cardLayout, columns]);
  const currentPage = pagination?.page ?? 1;
  const totalPages =
    pagination?.total != null
      ? Math.max(1, Math.ceil(pagination.total / pagination.pageSize))
      : undefined;
  const hasNext =
    pagination?.hasNextPage ??
    (totalPages !== undefined ? currentPage < totalPages : false);
  const hasPrev = currentPage > 1;

  const changePage = React.useCallback(
    (page: number) => {
      if (!pagination) return;
      setRowSelection({});
      pagination.onPageChange(page);
    },
    [pagination],
  );

  const paginationLabel = pagination
    ? t("dataTable.pageOf", {
        current: currentPage,
        total: totalPages ?? currentPage,
        count: pagination.total ?? data.length,
      })
    : undefined;

  return (
    <div className={cn("space-y-3", className)} data-table-density={density} data-layout={cardLayout ? "cards" : undefined}>
      {bulkActions && selectedIds.length > 0 ? (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-2.5 rounded-surface border border-primary/25 bg-card px-4 py-2.5 shadow-xs",
            // On a phone the list is long: keep the bar (and its actions) in reach while the cards scroll.
            cardLayout && "sticky top-2 z-20",
          )}
          data-testid="data-table-bulk-bar"
          role="toolbar"
          aria-label={t("dataTable.selected", { count: selectedIds.length })}
        >
          <span className="text-sm font-medium">
            {t("dataTable.selected", { count: selectedIds.length })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {bulkActions.map((action) => (
              <Button
                key={action.label}
                size="sm"
                className={cardLayout ? "min-h-11" : undefined}
                variant={action.variant ?? "default"}
                onClick={() => action.onClick(selectedIds, bulkControls)}
                disabled={action.disabled}
              >
                {action.icon ? (
                  <action.icon className="me-2 size-3.5" aria-hidden="true" />
                ) : null}
                {action.label}
              </Button>
            ))}
            <Button
              size="sm"
              className={cardLayout ? "min-h-11" : undefined}
              variant="ghost"
              onClick={() => setRowSelection({})}
            >
              {t("dataTable.clear")}
            </Button>
          </div>
        </div>
      ) : null}

      {cardLayout && cardPlan ? (
        <div className={cn("transition-opacity duration-150", refreshing && "opacity-60")}>
          <DataTableCards
            table={table}
            plan={cardPlan}
            isLoading={isLoading}
            skeletonRows={skeletonRows}
            emptyState={emptyState}
            onRowClick={onRowClick}
            label={label}
            selectAll={cardPlan.select ? <SelectAllHeader table={table} /> : null}
          />
        </div>
      ) : (
        <div
          className={cn(
            "overflow-hidden rounded-surface border border-border/80 bg-card shadow-layer transition-opacity duration-150",
            refreshing && "opacity-60",
          )}
        >
          <div className="relative overflow-x-auto">
            <table className="w-full" aria-busy={isLoading}>
              <thead className="sticky top-0 z-10 border-b border-border/75 bg-surface-2/70 dark:bg-surface-2/60">
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr key={headerGroup.id} className="text-start">
                    {headerGroup.headers.map((header) => {
                      const meta = header.column.columnDef.meta;
                      const hideClass =
                        meta?.hideOn === "sm"
                          ? "hidden sm:table-cell"
                          : meta?.hideOn === "md"
                            ? "hidden md:table-cell"
                            : meta?.hideOn === "lg"
                              ? "hidden lg:table-cell"
                              : meta?.hideOn === "xl"
                                ? "hidden xl:table-cell"
                                : meta?.hideOn === "2xl"
                                  ? "hidden 2xl:table-cell"
                                  : "";
                      const alignClass =
                        meta?.align === "end"
                          ? "text-end"
                          : meta?.align === "center"
                            ? "text-center"
                            : "text-start";
                      const canSort = header.column.getCanSort();
                      const sortDirection = header.column.getIsSorted();
                      const content = header.isPlaceholder
                        ? null
                        : flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          );

                      return (
                        <th
                          key={header.id}
                          scope="col"
                          className={cn(
                            "whitespace-nowrap text-xs font-medium uppercase tracking-wide text-muted-foreground",
                            dens.head,
                            alignClass,
                            hideClass,
                            meta?.width,
                          )}
                          aria-sort={
                            canSort
                              ? sortDirection === "asc"
                                ? "ascending"
                                : sortDirection === "desc"
                                  ? "descending"
                                  : "none"
                              : undefined
                          }
                        >
                          {canSort ? (
                            <button
                              type="button"
                              className={cn(
                                "inline-flex min-h-7 max-w-full items-center rounded-control px-1 uppercase tracking-wide text-inherit outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                                meta?.align === "end" && "ms-auto",
                                meta?.align === "center" && "mx-auto",
                              )}
                              onClick={header.column.getToggleSortingHandler()}
                            >
                              {content}
                            </button>
                          ) : (
                            content
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-border/50">
                {isLoading ? (
                  Array.from({ length: skeletonRows }).map((_, rowIndex) => (
                    <tr key={`skeleton-${rowIndex}`}>
                      {columns.map((_, columnIndex) => (
                        <td key={columnIndex} className={dens.cell}>
                          <Skeleton className="h-4 w-full max-w-[120px]" />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : data.length === 0 ? (
                  <tr>
                    <td colSpan={columns.length} className="h-32 text-center">
                      {emptyState ?? (
                        <span className="text-sm text-muted-foreground">
                          {t("dataTable.noData")}
                        </span>
                      )}
                    </td>
                  </tr>
                ) : (
                  table.getRowModel().rows.map((row) => (
                    <tr
                      key={row.id}
                      data-keyboard-focused={activeRowId === row.id ? "true" : undefined}
                      className={cn(
                        "transition-colors hover:bg-surface-2/40 dark:hover:bg-surface-2/45",
                        onRowClick && "cursor-pointer",
                        row.getIsSelected() && "bg-primary-subtle",
                        activeRowId === row.id &&
                          "bg-primary-subtle/40 ring-1 ring-inset ring-primary/40",
                      )}
                      onClick={
                        onRowClick
                          ? (event) => {
                              const target = event.target as HTMLElement;
                              if (
                                target.closest("button") ||
                                target.closest("a") ||
                                target.closest("input") ||
                                target.closest("select") ||
                                target.closest('[role="checkbox"]') ||
                                target.closest("[data-no-row-click]")
                              ) {
                                return;
                              }
                              onRowClick(row.original);
                            }
                          : undefined
                      }
                    >
                      {row.getVisibleCells().map((cell) => {
                        const meta = cell.column.columnDef.meta;
                        const hideClass =
                          meta?.hideOn === "sm"
                            ? "hidden sm:table-cell"
                            : meta?.hideOn === "md"
                              ? "hidden md:table-cell"
                              : meta?.hideOn === "lg"
                                ? "hidden lg:table-cell"
                                : meta?.hideOn === "xl"
                                  ? "hidden xl:table-cell"
                                  : meta?.hideOn === "2xl"
                                    ? "hidden 2xl:table-cell"
                                    : "";
                        const alignClass =
                          meta?.align === "end"
                            ? "text-end"
                            : meta?.align === "center"
                              ? "text-center"
                              : "text-start";
                        return (
                          <td
                            key={cell.id}
                            className={cn(
                              "text-sm align-middle",
                              // Long-text columns opt into wrapping via column
                              // meta; every other cell stays on one line.
                              meta?.wrap
                                ? "whitespace-normal break-words"
                                : "whitespace-nowrap",
                              dens.cell,
                              alignClass,
                              hideClass,
                              meta?.width,
                            )}
                            onClick={(event) => {
                              if (cell.column.id === "select") {
                                event.stopPropagation();
                              }
                            }}
                          >
                            {flexRender(
                              cell.column.columnDef.cell,
                              cell.getContext(),
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {showDensityToggle && !cardLayout ? (
          <div
            className="flex items-center gap-0.5 rounded-control border border-border/75 bg-surface-2/60 p-0.5 dark:bg-surface-1"
            role="group"
            aria-label={t("dataTable.density")}
          >
            {(["comfortable", "compact"] as UiDensity[]).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setDensity(option)}
                className={cn(
                  "rounded-control px-2.5 py-1 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  density === option
                    ? "border border-border/70 bg-card text-foreground shadow-xs dark:bg-surface-2"
                    : "border border-transparent text-muted-foreground hover:text-foreground",
                )}
                aria-pressed={density === option}
              >
                {option === "comfortable"
                  ? t("dataTable.normal")
                  : t("dataTable.compact")}
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}

        {pagination ? (
          <nav
            className="flex items-center gap-2"
            aria-label={paginationLabel}
          >
            <span className="text-xs text-muted-foreground" aria-live="polite">
              {pagination.total != null ? paginationLabel : `${currentPage}`}
            </span>
            <div className="flex items-center gap-1">
              {totalPages !== undefined ? (
                <Button
                  size="icon-sm"
                  className={cardLayout ? "size-11" : undefined}
                  variant="outline"
                  disabled={!hasPrev || pagination.isLoading}
                  onClick={() => changePage(1)}
                  aria-label={t("dataTable.firstPage")}
                >
                  <ChevronsLeft
                    className="size-4 rtl:rotate-180"
                    aria-hidden="true"
                  />
                </Button>
              ) : null}
              <Button
                size="icon-sm"
                className={cardLayout ? "size-11" : undefined}
                variant="outline"
                disabled={!hasPrev || pagination.isLoading}
                onClick={() => changePage(currentPage - 1)}
                aria-label={t("dataTable.prevPage")}
              >
                <ChevronLeft
                  className="size-4 rtl:rotate-180"
                  aria-hidden="true"
                />
              </Button>
              <Button
                size="icon-sm"
                className={cardLayout ? "size-11" : undefined}
                variant="outline"
                disabled={!hasNext || pagination.isLoading}
                onClick={() => changePage(currentPage + 1)}
                aria-label={t("dataTable.nextPage")}
              >
                {pagination.isLoading ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ChevronRight
                    className="size-4 rtl:rotate-180"
                    aria-hidden="true"
                  />
                )}
              </Button>
              {totalPages !== undefined ? (
                <Button
                  size="icon-sm"
                  className={cardLayout ? "size-11" : undefined}
                  variant="outline"
                  disabled={!hasNext || pagination.isLoading}
                  onClick={() => changePage(totalPages)}
                  aria-label={t("dataTable.lastPage")}
                >
                  <ChevronsRight
                    className="size-4 rtl:rotate-180"
                    aria-hidden="true"
                  />
                </Button>
              ) : null}
            </div>
          </nav>
        ) : null}
      </div>
      {/*
        The bulk bar above appears and disappears, which a screen reader does not announce. This one region stays in
        the page and says how many rows are selected. It is last, so it adds no gap to the spacing between blocks.
      */}
      {bulkActions ? (
        <div
          className="sr-only"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="data-table-selection-status"
        >
          {selectedIds.length > 0 ? t("dataTable.selected", { count: selectedIds.length }) : ""}
        </div>
      ) : null}
    </div>
  );
}

function SelectAllHeader<T>({ table }: { table: Table<T> }) {
  const { t } = useI18n();
  return (
    <Checkbox
      checked={
        table.getIsAllPageRowsSelected()
          ? true
          : table.getIsSomePageRowsSelected()
            ? "indeterminate"
            : false
      }
      onCheckedChange={(value) => table.toggleAllPageRowsSelected(Boolean(value))}
      aria-label={t("dataTable.selectAll")}
    />
  );
}

function SelectRowCell<T>({ row, table }: { row: Row<T>; table: Table<T> }) {
  const { t } = useI18n();
  return (
    <Checkbox
      checked={row.getIsSelected()}
      onCheckedChange={(value) => row.toggleSelected(Boolean(value))}
      aria-label={table.options.meta?.getRowLabel?.(row.original) || t("dataTable.selectRow")}
    />
  );
}

export function selectColumn<T>(): ColumnDef<T, unknown> {
  return {
    id: "select",
    header: ({ table }) => <SelectAllHeader table={table} />,
    cell: ({ row, table }) => <SelectRowCell row={row} table={table} />,
    meta: { width: "w-10", align: "center" },
    enableSorting: false,
  };
}
