"use client";

import React, { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "./Button";
import { SegmentedButton } from "./Chip";

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "stacklyra-edu-theme";
const THEME_EVENT = "stacklyra-edu-theme-change";

let activeViewTransitions = 0;
let fallbackTransitionTimer: number | null = null;

function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function resolveTheme(pref: ThemePreference): ResolvedTheme {
  return pref === "system" ? getSystemTheme() : pref;
}

function readStoredPreference(): ThemePreference {
  if (typeof window === "undefined") return "light";
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") {
      return stored;
    }
  } catch {
    // Storage disabled/blocked in privacy mode
  }
  return "light";
}

function applyThemeToDocument(pref: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(pref);
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", resolved);
  }
  return resolved;
}

export function useThemePreference() {
  const [preference, setPreference] = useState<ThemePreference>("light");
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const sync = () => {
      const pref = readStoredPreference();
      setPreference(pref);
      setResolvedTheme(applyThemeToDocument(pref));
    };

    sync();
    setMounted(true);

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onMediaChange = () => {
      if (readStoredPreference() === "system") {
        sync();
      }
    };

    window.addEventListener(THEME_EVENT, sync);
    window.addEventListener("storage", sync);
    media.addEventListener("change", onMediaChange);

    return () => {
      window.removeEventListener(THEME_EVENT, sync);
      window.removeEventListener("storage", sync);
      media.removeEventListener("change", onMediaChange);
    };
  }, []);

  const updateTheme = (next: ThemePreference) => {
    const commitTheme = () => {
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(STORAGE_KEY, next);
        } catch {
          // Storage disabled/blocked
        }
        applyThemeToDocument(next);
        window.dispatchEvent(new Event(THEME_EVENT));
      }
      setPreference(next);
      setResolvedTheme(resolveTheme(next));
    };

    if (typeof window === "undefined" || typeof document === "undefined") {
      commitTheme();
      return;
    }

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReducedMotion) {
      commitTheme();
      return;
    }

    const root = document.documentElement;
    const startVT = (
      document as Document & {
        startViewTransition?: (cb: () => void) => { finished: Promise<void> };
      }
    ).startViewTransition;

    if (typeof startVT === "function") {
      activeViewTransitions += 1;
      root.classList.add("theme-snap");
      const transition = startVT.call(document, () => {
        flushSync(() => {
          commitTheme();
        });
      });
      transition.finished
        .catch(() => undefined)
        .finally(() => {
          activeViewTransitions = Math.max(0, activeViewTransitions - 1);
          if (activeViewTransitions === 0) {
            root.classList.remove("theme-snap");
          }
        });
      return;
    }

    if (fallbackTransitionTimer !== null) {
      window.clearTimeout(fallbackTransitionTimer);
    }
    root.classList.add("theme-transitioning");
    commitTheme();
    fallbackTransitionTimer = window.setTimeout(() => {
      root.classList.remove("theme-transitioning");
      fallbackTransitionTimer = null;
    }, 260);
  };

  const toggleLightDark = () => {
    const next: ThemePreference = resolvedTheme === "dark" ? "light" : "dark";
    updateTheme(next);
  };

  return {
    preference,
    resolvedTheme,
    mounted,
    setTheme: updateTheme,
    toggleLightDark,
  };
}

export function ThemeToggle({ className = "" }: { className?: string }) {
  const { resolvedTheme, mounted, toggleLightDark } = useThemePreference();
  const isDark = mounted && resolvedTheme === "dark";

  return (
    <Button
      variant="icon"
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={toggleLightDark}
      className={className}
    >
      {isDark ? (
        <Sun className="w-5 h-5 text-md-primary" strokeWidth={1.8} />
      ) : (
        <Moon className="w-5 h-5" strokeWidth={1.8} />
      )}
    </Button>
  );
}

export function ThemeSelector() {
  const { preference, mounted, setTheme } = useThemePreference();
  const currentValue = mounted ? preference : "light";

  return (
    <SegmentedButton
      value={currentValue}
      onChange={(v) => setTheme(v as ThemePreference)}
      options={[
        {
          value: "light",
          label: "Light",
          icon: <Sun className="w-3.5 h-3.5" strokeWidth={1.8} />,
        },
        {
          value: "dark",
          label: "Dark",
          icon: <Moon className="w-3.5 h-3.5" strokeWidth={1.8} />,
        },
        {
          value: "system",
          label: "System",
          icon: <Monitor className="w-3.5 h-3.5" strokeWidth={1.8} />,
        },
      ]}
    />
  );
}
