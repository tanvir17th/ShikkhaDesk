"use client";

import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};
const isoToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());

/**
 * Today's date (YYYY-MM-DD, institution timezone) — "" while prerendering. Cache Components
 * forbids reading the clock during the prerender, so form defaults fill in after hydration.
 */
export function useToday() {
  return useSyncExternalStore(noopSubscribe, isoToday, () => "");
}
