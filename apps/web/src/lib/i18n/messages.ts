import type en from "../../../messages/en.json";

type Paths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Paths<T[K], `${P}${K}.`>;
}[keyof T & string];

/** Every leaf key in the catalog, e.g. "nav.dashboard". en.json is the source of truth. */
export type MessageKey = Paths<typeof en>;
