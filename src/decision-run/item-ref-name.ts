import type { ItemRef } from "../ticket-port/port.ts";

/** The item `ref` as a brief names it: `tracker:scope#id`. PURE. */
export const refName = (ref: ItemRef): string => `${ref.tracker}:${ref.scope}#${ref.id}`;
