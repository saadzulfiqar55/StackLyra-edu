import React from "react";
import { StackLyraLogo } from "@/components/ui/StackLyraLogo";
import { EDU_VERSION_TAG } from "@/lib/version";

export interface WorkspaceSplashProps {
  message?: string;
}

/**
 * Shared pre-hydration and session-check splash screen rendered by both
 * `src/app/loading.tsx` and the workspace shell while session state resolves.
 */
export function WorkspaceSplash({
  message = "Loading StackLyra Edu Workspace…",
}: WorkspaceSplashProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="min-h-screen bg-md-surface flex flex-col items-center justify-center gap-4 px-6 text-md-on-surface"
    >
      <StackLyraLogo size={56} className="drop-shadow-sm" />
      <div className="text-center space-y-1">
        <div className="text-lg font-semibold tracking-tight text-md-on-surface flex items-center justify-center gap-2">
          <span>StackLyra Edu</span>
          <span className="px-2 py-0.5 rounded-full bg-md-primary-container text-md-on-primary-container text-[11px] font-mono font-semibold">
            {EDU_VERSION_TAG}
          </span>
        </div>
        <div className="text-sm font-medium text-md-on-surface-variant">
          {message}
        </div>
      </div>
      <div className="w-40 h-1 rounded-full bg-md-primary-container overflow-hidden">
        <div className="w-1/2 h-full rounded-full bg-md-primary animate-pulse" />
      </div>
    </div>
  );
}

export default WorkspaceSplash;
