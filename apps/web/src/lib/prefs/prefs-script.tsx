"use client";

import { PREFS_SCRIPT } from "./preferences";

/**
 * Applies the saved theme before first paint (no light→dark flash).
 *
 * The tag only matters in the server-rendered HTML: the browser runs it synchronously while
 * parsing <head>. On the client we render nothing — React 19 warns about <script> elements it
 * creates (they would never execute anyway), and its hydration skips unmatched tags in <head>,
 * so the server-only tag hydrates cleanly.
 */
export function PrefsScript() {
  if (typeof window !== "undefined") return null;
  return <script dangerouslySetInnerHTML={{ __html: PREFS_SCRIPT }} />;
}
