"use client";

import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "./page";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  numeric?: boolean;
  className?: string;
  /** Hidden below this container width. */
  hideBelow?: "md" | "lg";
}

/**
 * Server-paginated table (page state lives in the URL / query key). Below 42rem the rows
 * render as cards. Compact density by default for staff screens (Phase 1 decision).
 */
export function ServerTable<T>({
  columns,
  rows,
  rowKey,
  total,
  page,
  pageSize,
  onPage,
  onPageSize,
  loading,
  error,
  onRetry,
  onRowClick,
  renderCard,
  density = "compact",
  empty,
}: {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  total: number;
  page: number;
  pageSize: number;
  onPage: (p: number) => void;
  onPageSize?: (n: number) => void;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  onRowClick?: (row: T) => void;
  renderCard: (row: T) => ReactNode;
  density?: "compact" | "comfortable";
  empty?: ReactNode;
}) {
  const t = useTranslations("common");
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <div className="@container/table">
      {error ? (
        <ErrorBlock error={error} onRetry={onRetry} />
      ) : loading && !rows ? (
        <LoadingBlock rows={8} />
      ) : !rows?.length ? (
        <EmptyBlock>{empty}</EmptyBlock>
      ) : (
        <>
          <div data-density={density} className={cn("density-rows hidden overflow-x-auto @2xl/table:block", loading && "opacity-60")}>
            <table className="w-full text-sm">
              <TableHeader className="bg-surface-muted">
                <TableRow className="hover:bg-transparent">
                  {columns.map((c) => (
                    <TableHead key={c.key} className={cn("px-3 text-xs font-semibold text-muted-foreground", c.numeric && "text-right", c.hideBelow === "lg" && "hidden @4xl/table:table-cell", c.className)}>
                      {c.header}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow
                    key={rowKey(r)}
                    className={cn(onRowClick && "cursor-pointer")}
                    onClick={onRowClick ? () => onRowClick(r) : undefined}
                    tabIndex={onRowClick ? 0 : undefined}
                    onKeyDown={onRowClick ? (e) => e.key === "Enter" && onRowClick(r) : undefined}
                  >
                    {columns.map((c) => (
                      <TableCell key={c.key} className={cn("px-3", c.numeric && "num", c.hideBelow === "lg" && "hidden @4xl/table:table-cell", c.className)}>
                        {c.cell(r)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </table>
          </div>
          <ul className="divide-y @2xl/table:hidden">
            {rows.map((r) => (
              <li key={rowKey(r)}>
                <button className="w-full p-4 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none" onClick={onRowClick ? () => onRowClick(r) : undefined}>
                  {renderCard(r)}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="flex flex-wrap items-center gap-3 border-t px-3 py-2 text-sm text-muted-foreground">
        <span className="num" aria-live="polite">
          {t("showing", { from, to, total })}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {onPageSize && (
            <Select value={String(pageSize)} onValueChange={(v) => onPageSize(Number(v))}>
              <SelectTrigger size="sm" className="w-18" aria-label="Rows per page">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[25, 50, 100].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Button variant="outline" size="icon-sm" aria-label={t("previous")} disabled={page <= 1} onClick={() => onPage(page - 1)}>
            <ChevronLeft />
          </Button>
          <span className="num">
            {page} / {pages}
          </span>
          <Button variant="outline" size="icon-sm" aria-label={t("nextPage")} disabled={page >= pages} onClick={() => onPage(page + 1)}>
            <ChevronRight />
          </Button>
        </div>
      </div>
    </div>
  );
}
