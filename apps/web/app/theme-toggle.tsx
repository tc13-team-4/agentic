"use client";
import { useEffect, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { parseTheme, themeKey, themes, type Theme } from "./theme";

const icons = { system: Monitor, light: Sun, dark: Moon };

// The root attribute is the source of truth, so a choice still applies to the
// open page when storage is unavailable.
const current = () => parseTheme(document.documentElement.dataset.theme);
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
function apply(theme: Theme) {
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  listeners.forEach((listener) => listener());
}
function choose(theme: Theme) {
  apply(theme);
  try {
    if (theme === "system") localStorage.removeItem(themeKey);
    else localStorage.setItem(themeKey, theme);
  } catch {
    // The choice lasts until the page reloads.
  }
}

export function ThemeToggle() {
  const theme = useSyncExternalStore<Theme>(subscribe, current, () => "system");
  useEffect(() => {
    // Keep other open tabs on the same theme. A null key means storage was cleared.
    function sync(event: StorageEvent) {
      if (event.key === themeKey || event.key === null)
        apply(parseTheme(event.newValue));
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const Icon = icons[theme];
  return (
    <div className="theme-toggle" title={"Theme: " + themes[theme]}>
      <Icon size={18} aria-hidden="true" />
      <select
        aria-label="Theme"
        value={theme}
        onChange={(event) => choose(parseTheme(event.target.value))}
      >
        {Object.entries(themes).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}
