"use client";

import * as React from "react";
import { Check, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MODE_KEY = "peoplix-theme";
const DARK_THEME_KEY = "peoplix-dark-theme";

/** Dark-mode palettes. Ids map to `.dark[data-dark-theme="…"]` blocks in globals.css. */
export const DARK_THEMES = [
  { id: "midnight", label: "Midnight", background: "#0b1020", card: "#111830", primary: "#818cf8" },
  { id: "graphite", label: "Graphite", background: "#0e0f11", card: "#17181b", primary: "#60a5fa" },
  { id: "forest", label: "Forest", background: "#07130f", card: "#0d1f19", primary: "#34d399" },
  { id: "plum", label: "Plum", background: "#130b1c", card: "#1c1229", primary: "#e879f9" },
  { id: "ember", label: "Ember", background: "#140f0a", card: "#1e1711", primary: "#fb923c" },
] as const;

export type DarkThemeId = (typeof DARK_THEMES)[number]["id"];
const DEFAULT_DARK_THEME: DarkThemeId = "midnight";
/** Must match `--background` in `:root` (globals.css). */
export const LIGHT_BACKGROUND = "#f7f7fb";

const DARK_BACKGROUNDS = Object.fromEntries(DARK_THEMES.map((t) => [t.id, t.background]));

/** Points the mobile browser bar (`<meta name="theme-color">`) at the active background. */
function syncThemeColor() {
  const d = document.documentElement;
  const color = d.classList.contains("dark")
    ? (DARK_BACKGROUNDS[d.dataset.darkTheme ?? ""] ?? DARK_BACKGROUNDS[DEFAULT_DARK_THEME])
    : LIGHT_BACKGROUND;
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    m.content = color;
  });
}

function setMode(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  try {
    localStorage.setItem(MODE_KEY, dark ? "dark" : "light");
  } catch {}
  syncThemeColor();
}

export function ThemeToggle() {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Toggle dark mode"
      onClick={() => setMode(!document.documentElement.classList.contains("dark"))}
    >
      <Sun className="hidden dark:block" />
      <Moon className="dark:hidden" />
    </Button>
  );
}

const darkThemeListeners = new Set<() => void>();

function subscribeDarkTheme(cb: () => void) {
  darkThemeListeners.add(cb);
  return () => darkThemeListeners.delete(cb);
}

function getDarkTheme(): DarkThemeId {
  const attr = document.documentElement.dataset.darkTheme;
  return DARK_THEMES.find((t) => t.id === attr)?.id ?? DEFAULT_DARK_THEME;
}

function applyDarkTheme(id: DarkThemeId) {
  document.documentElement.dataset.darkTheme = id;
  try {
    localStorage.setItem(DARK_THEME_KEY, id);
  } catch {}
  setMode(true); // also syncs the browser-bar color
  darkThemeListeners.forEach((cb) => cb());
}

/** Swatch picker for the dark-mode palette. Choosing one also switches to dark mode. */
export function DarkThemePicker() {
  const current = React.useSyncExternalStore(subscribeDarkTheme, getDarkTheme, () => DEFAULT_DARK_THEME);
  const choose = applyDarkTheme;

  return (
    <div role="radiogroup" aria-label="Dark theme" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {DARK_THEMES.map((t) => {
        const selected = t.id === current;
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => choose(t.id)}
            className={cn(
              "rounded-lg border p-2 text-left transition-colors hover:bg-muted",
              selected && "border-primary ring-1 ring-primary",
            )}
          >
            <div className="flex h-14 overflow-hidden rounded-md" style={{ background: t.background }}>
              <div className="m-2 flex flex-1 flex-col justify-end gap-1 rounded p-1.5" style={{ background: t.card }}>
                <span className="h-1.5 w-2/3 rounded-full opacity-40" style={{ background: "#ffffff" }} />
                <span className="h-1.5 w-1/3 rounded-full" style={{ background: t.primary }} />
              </div>
            </div>
            <div className="mt-2 flex items-center justify-between text-sm font-medium">
              {t.label}
              {selected && <Check className="size-4 text-primary" />}
            </div>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Inline script that applies the saved theme (mode + dark palette) before paint, then points
 * the browser-bar color at it — immediately and again once the metadata tags are in the DOM.
 * Until the user picks a mode explicitly, it keeps following live OS light/dark changes.
 */
export const themeScript = `try{var d=document.documentElement,t=localStorage.getItem('${MODE_KEY}'),p=localStorage.getItem('${DARK_THEME_KEY}'),b=${JSON.stringify(DARK_BACKGROUNDS)},q=matchMedia('(prefers-color-scheme: dark)');if(!b[p])p='${DEFAULT_DARK_THEME}';d.dataset.darkTheme=p;if(t==='dark'||(!t&&q.matches))d.classList.add('dark');var s=function(){var c=d.classList.contains('dark')?(b[d.dataset.darkTheme]||b['${DEFAULT_DARK_THEME}']):'${LIGHT_BACKGROUND}';document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.content=c})};s();document.addEventListener('DOMContentLoaded',s);q.addEventListener('change',function(e){try{if(localStorage.getItem('${MODE_KEY}'))return}catch(x){}d.classList.toggle('dark',e.matches);s()})}catch(e){}`;
