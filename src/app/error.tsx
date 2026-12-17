"use client";

import React, { useEffect } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button, Card } from "@/components/ui/m3";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[AppError]", error);
  }, [error]);

  return (
    <div className="min-h-screen bg-md-surface text-md-on-surface flex items-center justify-center p-4">
      <Card className="w-full max-w-md text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-md-error-container text-md-on-error-container flex items-center justify-center">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h1 className="font-display text-xl font-bold">Something went wrong</h1>
          <p className="text-sm text-md-on-surface-variant">
            An unexpected error interrupted this screen. Your school data is safe — try reloading.
          </p>
          {error.digest && (
            <p className="text-[11px] font-mono text-md-on-surface-variant pt-1">
              Ref: {error.digest}
            </p>
          )}
        </div>
        <div className="flex items-center justify-center gap-2 pt-1">
          <Button
            variant="filled"
            size="sm"
            icon={<RefreshCw className="w-4 h-4" />}
            onClick={() => reset()}
          >
            Try Again
          </Button>
          <Button
            variant="outlined"
            size="sm"
            onClick={() => window.location.assign("/")}
          >
            Go Home
          </Button>
        </div>
      </Card>
    </div>
  );
}
