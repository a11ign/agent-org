import type { ItemRef } from "../ticket-port/port.ts";
import { refName } from "./item-ref-name.ts";

/** What cannot be trimmed is over the cap by itself. */
export class BriefTooLargeError extends Error {
  readonly item: ItemRef;
  readonly bytes: number;
  readonly cap: number;
  constructor(item: ItemRef, bytes: number, cap: number) {
    super(`the brief for ${refName(item)} was not built: its untrimmable part (event, title, flags, relations, question) is ${bytes} bytes against a cap of ${cap}`);
    this.name = "BriefTooLargeError";
    this.item = item;
    this.bytes = bytes;
    this.cap = cap;
  }
}
