"use client";

import React from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Loader2 } from "lucide-react";
import { Button } from "./Button";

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

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-md-divider text-xs text-md-on-surface-variant">
      <div className="flex items-center gap-2 min-w-0">
        {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-md-primary shrink-0" />}
        <span className="font-mono tabular-nums">
          {total === 0
            ? `0 ${itemLabel}`
            : `Showing ${start}–${end} of ${total.toLocaleString()} ${itemLabel}`}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {onPageSizeChange && (
          <label className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span>Rows:</span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              disabled={loading}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="h-8 px-2 rounded-lg bg-md-surface-container-lowest border border-md-outline-variant/80 text-xs font-mono text-md-on-surface outline-none focus:border-md-primary cursor-pointer"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="inline-flex items-center gap-1 shrink-0">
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
          <Button
            variant="outlined"
            size="sm"
            disabled={loading || safePage <= 1}
            icon={<ChevronLeft className="w-3.5 h-3.5" />}
            onClick={() => onPageChange(safePage - 1)}
          >
            Prev
          </Button>
          <span className="px-2.5 font-mono tabular-nums whitespace-nowrap text-md-on-surface font-medium">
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
        </div>
      </div>
    </div>
  );
}
