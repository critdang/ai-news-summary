"use client";

import { useSyncExternalStore } from "react";
import { Sun, Moon, Monitor } from "lucide-react";
import { useTheme } from "@/lib/hooks/useTheme";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/components/LanguageProvider";

const THEMES = [
  { id: "light" as const, icon: Sun, label: "Light" },
  { id: "dark" as const, icon: Moon, label: "Dark" },
  { id: "system" as const, icon: Monitor, label: "System" },
];

export function ThemeToggle({
  collapsed = false,
  compact = false,
}: {
  collapsed?: boolean;
  compact?: boolean;
}) {
  const { theme, setTheme } = useTheme();
  const { t } = useLanguage();
  const systemIsDark = useSyncExternalStore(
    (onChange) => {
      const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      mediaQuery.addEventListener("change", onChange);
      return () => mediaQuery.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
    // Keep the server and initial client HTML identical, then let React update
    // after hydration with the browser's actual system preference.
    () => false,
  );

  if (compact) {
    // The first client render must match the server. Reading matchMedia here
    // before hydration creates different button labels/icons on dark systems.
    const isDark = theme === "dark" || (theme === "system" && systemIsDark);
    return (
      <button
        onClick={() => setTheme(isDark ? "light" : "dark")}
        className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-2 text-xs hover:bg-muted transition-colors"
        title={t(isDark ? "Switch to light theme" : "Switch to dark theme")}
        aria-label={t(isDark ? "Switch to light theme" : "Switch to dark theme")}
        aria-pressed={isDark}
      >
        {isDark ? <Sun size={14} /> : <Moon size={14} />}
        <span className="hidden sm:inline">{t("Theme")}</span>
      </button>
    );
  }

  if (collapsed) {
    // Cycle through themes on click
    const next = theme === "light" ? "dark" : theme === "dark" ? "system" : "light";
    const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
    return (
      <button
        onClick={() => setTheme(next)}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-sidebar-foreground hover:bg-sidebar-accent transition-colors"
        title={`${t("Theme")}: ${t(theme)}`}
      >
        <Icon size={16} />
      </button>
    );
  }

  return (
    <div className="flex items-center rounded-lg bg-sidebar-accent/60 p-0.5">
      {THEMES.map((option) => {
        const Icon = option.icon;
        return (
          <button
            key={option.id}
            onClick={() => setTheme(option.id)}
            className={cn(
              "flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-all",
              theme === option.id
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
            title={t(option.label)}
          >
            <Icon size={12} />
          </button>
        );
      })}
    </div>
  );
}
