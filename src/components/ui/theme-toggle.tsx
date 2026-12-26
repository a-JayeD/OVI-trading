"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { cn } from "./primitives";

export const THEME_STORAGE_KEY = "ovi-theme";
const LIGHT_THEME_COLOR = "#f6f4ef";
const DARK_THEME_COLOR = "#0d0e10";

function syncThemeColor(dark: boolean) {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? DARK_THEME_COLOR : LIGHT_THEME_COLOR);
}

/** Subscribes to the <html> class list so the toggle reflects the pre-paint theme script and cross-tab updates. */
export function useDarkMode(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mo = new MutationObserver(cb);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
      const onStorage = (e: StorageEvent) => {
        if (e.key !== THEME_STORAGE_KEY) return;
        const next = e.newValue === "dark";
        document.documentElement.classList.toggle("dark", next);
        syncThemeColor(next);
        cb();
      };
      window.addEventListener("storage", onStorage);
      return () => {
        mo.disconnect();
        window.removeEventListener("storage", onStorage);
      };
    },
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );
}

const VARIANTS = {
  ghost: "rounded-lg p-2 text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink",
  pill: "inline-flex h-9 w-9 items-center justify-center rounded-full border border-line-strong bg-surface text-ink-2 shadow-[var(--shadow-card)] transition-colors hover:border-gold-ink hover:bg-surface-2 hover:text-gold-ink dark:bg-surface-2 dark:hover:border-gold dark:hover:text-gold sm:h-10 sm:w-10",
};

export function ThemeToggle({
  variant = "ghost",
  className,
  lightLabel = "Switch to light theme",
  darkLabel = "Switch to dark theme",
  lightTitle = "Switch to light theme",
  darkTitle = "Switch to dark theme",
}: {
  variant?: keyof typeof VARIANTS;
  className?: string;
  lightLabel?: string;
  darkLabel?: string;
  lightTitle?: string;
  darkTitle?: string;
}) {
  const dark = useDarkMode();
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    syncThemeColor(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next ? "dark" : "light");
    } catch {}
  };
  return (
    <button
      type="button"
      onClick={toggle}
      className={cn(VARIANTS[variant], className)}
      aria-label={dark ? lightLabel : darkLabel}
      aria-pressed={dark}
      title={dark ? lightTitle : darkTitle}
    >
      {dark ? <Sun className="h-[18px] w-[18px]" aria-hidden /> : <Moon className="h-[18px] w-[18px]" aria-hidden />}
    </button>
  );
}
