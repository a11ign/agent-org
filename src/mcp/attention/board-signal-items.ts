// @ts-check
/** `needs_attention`'s items from the board's signals (A11-533): each signal a source on the board's side wrote (`board-signals/store.ts`) is one item, in its own words. PURE. */
import type { BoardSignal } from "../../ticket-mode/board-signals/store.ts";
import type { AttentionItem } from "../needs-attention.ts";

/** One item for each of `signals`, as the board's source wrote it; none when the signals are unread (null). PURE. */
export const boardSignalItems = (signals: readonly BoardSignal[] | null): AttentionItem[] =>
  (signals ?? []).map(({ kind, key, reason, since, act, target }) => ({ kind, key, reason, since, act, ...(target === undefined ? {} : { target }) }));
