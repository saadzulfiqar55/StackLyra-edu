"use client";

import React from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Loader2 } from "lucide-react";
import { Button } from "./Button";
import { CompactSelect } from "./Select";

export interface PaginationBarProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
  pageSizeOptions?: number[];
  loading?: boolean;
  itemLabel?: string;
}

/**
 * Reusable Material 3 Expressive pagination bar for both server-paginated
 * and client-paginated lists/tables. Mobile-safe with shrink-0 controls.
 */
export function PaginationBar({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [25, 50, 100],
  loading = false,
  itemLabel = "items",
}: PaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(total, safePage * pageSize);

  const pageSizeSelect = onPageSizeChange ? (
    <CompactSelect
      value={String(pageSize)}
      onChange={(v) => onPageSizeChange(Number(v))}
      prefixLabel="Rows"
      variant="chip"
      options={pageSizeOptions.map((opt) => ({
        value: String(opt),
        label: String(opt),
      }))}
    />
  ) : null;

  return (
    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3 pt-3 border-t border-md-divider text-xs text-md-on-surface-variant min-w-0 max-w-full">
      <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-md-primary shrink-0" />}
          <span className="font-mono tabular-nums truncate">
            {total === 0
              ? `0 ${itemLabel}`
              : `Showing ${start}–${end} of ${total.toLocaleString()} ${itemLabel}`}
          </span>
        </div>
        {pageSizeSelect && <div className="sm:hidden shrink-0">{pageSizeSelect}</div>}
      </div>

      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 min-w-0 max-w-full">
        {pageSizeSelect && <div className="hidden sm:block shrink-0">{pageSizeSelect}</div>}

        <div className="flex items-center justify-between sm:justify-start gap-1 w-full sm:w-auto min-w-0">
          <span className="hidden sm:inline-flex shrink-0">
            <Button
              variant="icon"
              size="sm"
              aria-label="First page"
              title="First page"
              disabled={loading || safePage <= 1}
              onClick={() => onPageChange(1)}
            >
              <ChevronsLeft className="w-4 h-4" />
            </Button>
          </span>
          <Button
            variant="outlined"
            size="sm"
            disabled={loading || safePage <= 1}
            icon={<ChevronLeft className="w-3.5 h-3.5" />}
            onClick={() => onPageChange(safePage - 1)}
          >
            Prev
          </Button>
          <span className="px-2 sm:px-2.5 font-mono tabular-nums whitespace-nowrap text-md-on-surface font-medium">
            {safePage} / {totalPages}
          </span>
          <Button
            variant="outlined"
            size="sm"
            disabled={loading || safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
          >
            <span className="inline-flex items-center gap-1">
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </span>
          </Button>
          <span className="hidden sm:inline-flex shrink-0">
            <Button
              variant="icon"
              size="sm"
              aria-label="Last page"
              title="Last page"
              disabled={loading || safePage >= totalPages}
              onClick={() => onPageChange(totalPages)}
            >
              <ChevronsRight className="w-4 h-4" />
            </Button>
          </span>
        </div>
      </div>
    </div>
  );
}
