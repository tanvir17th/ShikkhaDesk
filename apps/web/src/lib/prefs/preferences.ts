"use client";

/**
 * Theme preference, persisted in a cookie and applied before first paint by
 * PREFS_SCRIPT (see app/[locale]/layout.tsx). Reading cookies in the root layout
 * would opt every route out of static prerendering under Cache Components.
 * Language is NOT a preference here: it lives in the URL (next-intl, /bn | /en).
 */
import { useSyncExternalStore } from "react";

export type ThemePref = "light" | "dark" | "system";

export const THEME_COOKIE = "sd-theme";

/** Runs synchronously in <head>. Keep it tiny and dependency-free. */
export const PREFS_SCRIPT = `(function(){try{var d=document.documentElement,c=document.cookie;function g(n){var m=c.match(new RegExp('(?:^|; )'+n+'=([^;]*)'));return m?decodeURIComponent(m[1]):null}var t=g('${THEME_COOKIE}')||'system';var dk=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);d.classList.toggle('dark',dk);d.dataset.theme=t}catch(e){}})()`;

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(cb: () => void) {
  listeners.add(cb);
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onMq = () => {
    if (readTheme() === "system") applyTheme("system");
    cb();
  };
  mq.addEventListener("change", onMq);
  return () => {
    listeners.delete(cb);
    mq.removeEventListener("change", onMq);
  };
}

function writeCookie(name: string, value: string) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; SameSite=Lax`;
}

function readTheme(): ThemePref {
  return (document.documentElement.dataset.theme as ThemePref) ?? "system";
}

function applyTheme(theme: ThemePref) {
  const root = document.documentElement;
  const dark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.classList.toggle("dark", dark);
  root.dataset.theme = theme;
}

export function setTheme(theme: ThemePref) {
  applyTheme(theme);
  writeCookie(THEME_COOKIE, theme);
  emit();
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, readTheme, () => "system" as ThemePref);
  const resolved = useSyncExternalStore(
    subscribe,
    (): "light" | "dark" => (document.documentElement.classList.contains("dark") ? "dark" : "light"),
    (): "light" | "dark" => "light",
  );
  return { theme, resolved, setTheme };
}
