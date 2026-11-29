"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  columnFilteringFeature,
  columnVisibilityFeature,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  filterFn_includesString,
  flexRender,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
  type ColumnDef,
  type ColumnFiltersState,
  type FilterFn,
  type PaginationState,
  type Row,
  type RowSelectionState,
  type SortingState,
  type ColumnVisibilityState,
  type RowData,
} from "@tanstack/react-table";
import {
  AlertOctagon,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Copy,
  Filter,
  Rows3,
  Rows4,
  SearchX,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useTenantPreview } from "@/lib/tenant/tenant-preview";
import { cn } from "@/lib/utils";

export type Density = "compact" | "comfortable";

export interface Facet {
  columnId: string;
  label: string;
  options: { value: string; label: string }[];
}

export interface BulkSelection<T extends RowData> {
  /** Explicitly selected rows (current page or across pages). */
  rows: T[];
  /** True when the user chose "select all N matching": send the FILTER to the server, not ids. */
  allMatching: boolean;
  count: number;
}

interface DataTableProps<T extends RowData> {
  data: T[];
  columns: DataTableColumn<T>[];
  /** Id of the column pinned to the left next to the checkbox. */
  stickyColumnId: string;
  searchPlaceholder: string;
  facets?: Facet[];
  defaultDensity: Density;
  bulkActions?: (sel: BulkSelection<T>, clear: () => void) => ReactNode;
  toolbarActions?: (filteredCount: number) => ReactNode;
  renderCard: (row: Row<DataTableFeatures, T>) => ReactNode;
  /** Demo switches; in production these come from the query state. */
  state?: "ready" | "loading" | "error";
  getRowId: (row: T) => string;
}

/** Multi-select facet filter: row passes when its value is one of the chosen options. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- registry-wide filter, row type unknown here
const facetFilter: FilterFn<any, any> = (row, id, value: string[]) =>
  !value?.length || value.includes(String(row.getValue(id)));

/**
 * TanStack Table v9: features are registered explicitly (tree-shaken).
 * Keep this object at module scope — it must be referentially stable.
 */
export const dataTableFeatures = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  columnVisibilityFeature,
  rowSelectionFeature,
  rowPaginationFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  filterFns: { includesString: filterFn_includesString, facet: facetFilter },
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
});
export type DataTableFeatures = typeof dataTableFeatures;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- column value types vary per column
export type DataTableColumn<T extends RowData> = ColumnDef<DataTableFeatures, T, any>;

/**
 * High-density table pattern. Demo runs client-side; production passes
 * `manualPagination/manualSorting/manualFiltering` and the same state objects
 * are serialised into the URL and the API query (SRS 6.2).
 */
export function DataTable<T extends RowData>({
  data,
  columns,
  stickyColumnId,
  searchPlaceholder,
  facets = [],
  defaultDensity,
  bulkActions,
  toolbarActions,
  renderCard,
  state = "ready",
  getRowId,
}: DataTableProps<T>) {
  const { fmt } = useTenantPreview();
  const [density, setDensity] = useState<Density>(defaultDensity);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [globalFilter, setGlobalFilter] = useState("");
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 25 });
  const [allMatching, setAllMatching] = useState(false);

  const selectColumn = useMemo<DataTableColumn<T>>(
    () => ({
      id: "__select",
      enableHiding: false,
      enableSorting: false,
      header: ({ table }) => (
        <Checkbox
          aria-label="Select all rows on this page"
          checked={
            table.getIsAllPageRowsSelected() ||
            // v9: getIsSome* now includes the all-selected case
            (table.getIsSomePageRowsSelected() && !table.getIsAllPageRowsSelected() && "indeterminate")
          }
          onCheckedChange={(v) => {
            table.toggleAllPageRowsSelected(!!v);
            if (!v) setAllMatching(false);
          }}
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          aria-label="Select row"
          checked={row.getIsSelected()}
          onCheckedChange={(v) => {
            row.toggleSelected(!!v);
            setAllMatching(false);
          }}
        />
      ),
    }),
    [],
  );

  const allColumns = useMemo(() => [selectColumn, ...columns], [selectColumn, columns]);
  const table = useTable({
    features: dataTableFeatures,
    data,
    columns: allColumns,
    state: { sorting, columnFilters, globalFilter, rowSelection, columnVisibility, pagination },
    getRowId,
    globalFilterFn: "includesString",
    onSortingChange: setSorting,
    onColumnFiltersChange: (u) => {
      setColumnFilters(u);
      setAllMatching(false);
      setPagination((p) => ({ ...p, pageIndex: 0 }));
    },
    onGlobalFilterChange: (u) => {
      setGlobalFilter(u);
      setPagination((p) => ({ ...p, pageIndex: 0 }));
    },
    onRowSelectionChange: setRowSelection,
    onColumnVisibilityChange: setColumnVisibility,
    onPaginationChange: setPagination,
  });

  const filteredCount = table.getFilteredRowModel().rows.length;
  const selectedRows = table.getSelectedRowModel().rows;
  const selCount = allMatching ? filteredCount : selectedRows.length;
  const pageAllSelected = table.getIsAllPageRowsSelected();
  const { pageIndex, pageSize } = pagination;
  const from = filteredCount === 0 ? 0 : pageIndex * pageSize + 1;
  const to = Math.min(filteredCount, (pageIndex + 1) * pageSize);
  const activeFacetCount = columnFilters.reduce((n, f) => n + ((f.value as string[])?.length ?? 0), 0);
  const clearSelection = () => {
    setRowSelection({});
    setAllMatching(false);
  };

  return (
    <div className="@container/table overflow-hidden rounded-xl border bg-card">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <Input
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
          className="h-8 w-full @xl/table:w-64"
        />
        {facets.map((facet) => {
          const col = table.getColumn(facet.columnId);
          const selected = (col?.getFilterValue() as string[] | undefined) ?? [];
          return (
            <DropdownMenu key={facet.columnId}>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="border-dashed">
                  <Filter /> {facet.label}
                  {selected.length > 0 && (
                    <Badge variant="secondary" className="ml-0.5 h-4 px-1.5 num">
                      {selected.length}
                    </Badge>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52">
                <DropdownMenuLabel>{facet.label}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {facet.options.map((o) => (
                  <DropdownMenuCheckboxItem
                    key={o.value}
                    checked={selected.includes(o.value)}
                    onSelect={(e) => e.preventDefault()}
                    onCheckedChange={(v) => {
                      const next = v ? [...selected, o.value] : selected.filter((s) => s !== o.value);
                      col?.setFilterValue(next.length ? next : undefined);
                    }}
                  >
                    {o.label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        })}
        <div className="ml-auto flex items-center gap-2">
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            value={density}
            onValueChange={(v) => v && setDensity(v as Density)}
            aria-label="Row density"
          >
            <ToggleGroupItem value="compact" aria-label="Compact rows" title="Compact (36px)">
              <Rows4 />
            </ToggleGroupItem>
            <ToggleGroupItem value="comfortable" aria-label="Comfortable rows" title="Comfortable (44px)">
              <Rows3 />
            </ToggleGroupItem>
          </ToggleGroup>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" aria-label="Choose columns">
                <Columns3 /> <span className="hidden @2xl/table:inline">Columns</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {table
                .getAllLeafColumns()
                .filter((c) => c.getCanHide())
                .map((c) => (
                  <DropdownMenuCheckboxItem
                    key={c.id}
                    checked={c.getIsVisible()}
                    onSelect={(e) => e.preventDefault()}
                    onCheckedChange={(v) => c.toggleVisibility(!!v)}
                  >
                    {typeof c.columnDef.header === "string" ? c.columnDef.header : c.id}
                  </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {toolbarActions?.(filteredCount)}
        </div>
      </div>

      {/* Active filter chips */}
      {activeFacetCount > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b bg-surface-muted px-3 py-2">
          {columnFilters.flatMap((f) =>
            (f.value as string[]).map((v) => {
              const facet = facets.find((x) => x.columnId === f.id);
              return (
                <Badge key={`${f.id}-${v}`} variant="outline" className="h-6 gap-1 bg-card pr-1">
                  <span className="text-muted-foreground">{facet?.label}:</span>
                  {facet?.options.find((o) => o.value === v)?.label ?? v}
                  <button
                    aria-label={`Remove filter ${v}`}
                    className="rounded-sm p-0.5 hover:bg-muted"
                    onClick={() => {
                      const next = (f.value as string[]).filter((x) => x !== v);
                      table.getColumn(f.id)?.setFilterValue(next.length ? next : undefined);
                    }}
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              );
            }),
          )}
          <Button variant="link" size="xs" onClick={() => table.resetColumnFilters()}>
            Clear all
          </Button>
        </div>
      )}

      {/* Bulk action bar replaces nothing — it slides in above the grid when rows are selected. */}
      {selCount > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-secondary px-3 py-2 text-sm text-secondary-foreground">
          <strong className="num">{fmt.number(selCount)}</strong> selected
          {pageAllSelected && !allMatching && filteredCount > selectedRows.length && (
            <Button variant="link" size="xs" className="text-secondary-foreground underline" onClick={() => setAllMatching(true)}>
              Select all {fmt.number(filteredCount)} matching filters
            </Button>
          )}
          {allMatching && <span className="text-xs">(applies to the current filter, server-side)</span>}
          <div className="ml-auto flex items-center gap-1.5">
            {bulkActions?.({ rows: selectedRows.map((r) => r.original), allMatching, count: selCount }, clearSelection)}
            <Button variant="ghost" size="icon-sm" aria-label="Clear selection" onClick={clearSelection}>
              <X />
            </Button>
          </div>
        </div>
      )}

      {state === "error" ? (
        <ErrorState />
      ) : (
        <>
          {/* Grid (wide containers) */}
          <div
            data-density={density}
            className="density-rows hidden max-h-[560px] overflow-auto @2xl/table:block"
          >
            <table className="w-full caption-bottom border-separate border-spacing-0 text-sm">
              <TableHeader className="sticky top-0 z-20 bg-card [&_th]:border-b">
                {table.getHeaderGroups().map((hg) => (
                  <TableRow key={hg.id} className="hover:bg-transparent">
                    {hg.headers.map((h) => {
                      const sticky = h.column.id === "__select" ? "left-0 w-10 pl-3" : h.column.id === stickyColumnId ? "left-10 border-r" : "";
                      const sortable = h.column.getCanSort();
                      const sorted = h.column.getIsSorted();
                      const numeric = (h.column.columnDef.meta as { numeric?: boolean } | undefined)?.numeric;
                      return (
                        <TableHead
                          key={h.id}
                          aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                          className={cn("bg-card text-xs font-semibold text-muted-foreground", sticky && `sticky z-10 ${sticky}`, numeric && "text-right")}
                        >
                          {sortable ? (
                            <button
                              className={cn("inline-flex items-center gap-1 rounded hover:text-foreground", numeric && "flex-row-reverse")}
                              onClick={h.column.getToggleSortingHandler()}
                            >
                              {flexRender(h.column.columnDef.header, h.getContext())}
                              {sorted === "asc" ? <ArrowUp className="size-3" /> : sorted === "desc" ? <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-40" />}
                            </button>
                          ) : (
                            flexRender(h.column.columnDef.header, h.getContext())
                          )}
                        </TableHead>
                      );
                    })}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {state === "loading"
                  ? Array.from({ length: 8 }, (_, i) => (
                      <TableRow key={i}>
                        {table.getVisibleLeafColumns().map((c) => (
                          <TableCell key={c.id} className="border-b">
                            <Skeleton className="h-4 w-full max-w-32" />
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  : table.getRowModel().rows.map((row) => (
                      <TableRow
                        key={row.id}
                        data-state={row.getIsSelected() || allMatching ? "selected" : undefined}
                        className="group/row hover:bg-muted data-[state=selected]:bg-secondary/60"
                      >
                        {row.getVisibleCells().map((cell) => {
                          const sticky =
                            cell.column.id === "__select" ? "left-0 w-10 pl-3" : cell.column.id === stickyColumnId ? "left-10 border-r" : "";
                          const numeric = (cell.column.columnDef.meta as { numeric?: boolean } | undefined)?.numeric;
                          return (
                            <TableCell
                              key={cell.id}
                              className={cn(
                                "border-b",
                                sticky && `sticky z-[5] bg-card group-hover/row:bg-muted group-data-[state=selected]/row:bg-secondary ${sticky}`,
                                numeric && "num",
                              )}
                            >
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
              </TableBody>
            </table>
            {state === "ready" && filteredCount === 0 && <EmptyState onClear={() => { setGlobalFilter(""); table.resetColumnFilters(); }} />}
          </div>

          {/* Card list (narrow containers) — same data, same selection */}
          <ul className="divide-y @2xl/table:hidden">
            {state === "loading"
              ? Array.from({ length: 4 }, (_, i) => (
                  <li key={i} className="space-y-2 p-4">
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-3 w-3/4" />
                  </li>
                ))
              : table.getRowModel().rows.map((row) => (
                  <li key={row.id} className="flex gap-3 p-4" data-state={row.getIsSelected() ? "selected" : undefined}>
                    <Checkbox
                      aria-label="Select row"
                      className="mt-0.5"
                      checked={row.getIsSelected()}
                      onCheckedChange={(v) => row.toggleSelected(!!v)}
                    />
                    <div className="min-w-0 flex-1">{renderCard(row)}</div>
                  </li>
                ))}
            {state === "ready" && filteredCount === 0 && <EmptyState onClear={() => { setGlobalFilter(""); table.resetColumnFilters(); }} />}
          </ul>
        </>
      )}

      {/* Pagination */}
      <div className="flex flex-wrap items-center gap-3 border-t px-3 py-2 text-sm text-muted-foreground">
        <span className="num">
          {fmt.number(from)}–{fmt.number(to)} of {fmt.number(filteredCount)}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden @xl/table:inline">Rows per page</span>
          <Select value={String(pageSize)} onValueChange={(v) => table.setPageSize(Number(v))}>
            <SelectTrigger size="sm" className="w-18" aria-label="Rows per page">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[10, 25, 50, 100].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
            <ChevronLeft />
          </Button>
          <span className="num">
            {fmt.number(pageIndex + 1)} / {fmt.number(Math.max(1, table.getPageCount()))}
          </span>
          <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
            <ChevronRight />
          </Button>
        </div>
      </div>
    </div>
  );
}

function EmptyState({ onClear }: { onClear: () => void }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
      <SearchX className="size-8 text-muted-foreground" />
      <p className="font-medium">No students match these filters</p>
      <p className="max-w-sm text-sm text-muted-foreground">Try removing a filter or searching by student ID instead of name.</p>
      <Button variant="outline" size="sm" onClick={onClear}>
        Clear search & filters
      </Button>
    </div>
  );
}

/** NFR-017: every user-facing error carries the correlation id that links to backend traces. */
function ErrorState() {
  const correlationId = "req_01JD8Z3K7Q2M4X9V6T1N5B8C0F";
  return (
    <div role="alert" className="flex flex-col items-center gap-2 px-6 py-14 text-center">
      <AlertOctagon className="size-8 text-destructive" />
      <p className="font-medium">We couldn’t load students</p>
      <p className="max-w-md text-sm text-muted-foreground">
        Your data is safe. Try again in a moment — if it keeps happening, share this reference with support.
      </p>
      <button
        className="mt-1 inline-flex items-center gap-1.5 rounded-md border bg-muted px-2 py-1 font-mono text-xs"
        onClick={() => {
          void navigator.clipboard?.writeText(correlationId);
          toast.success("Reference copied");
        }}
      >
        {correlationId} <Copy className="size-3" />
      </button>
      <Button size="sm" className="mt-2">
        Retry
      </Button>
    </div>
  );
}
