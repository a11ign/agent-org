import { unicode } from "@clack/prompts";
import type { Choice, PickQuestion } from "./prompts.ts";

const HINT = "↑↓ move · space select · enter confirm";
const FILTER_HINT = `${HINT} · type to filter`;
const NONE_TICKED = "Nothing is ticked: press space on an item, then enter.";
/** Past this many ticked labels the answer is shown as a count. */
const LABELS_SHOWN = 3;

/** The marks a list draws: Unicode where the terminal has it, ASCII where it does not. */
export const marks = unicode ? { on: "◼", off: "◻", pointer: "›", more: "…" } : { on: "[x]", off: "[ ]", pointer: ">", more: "..." };

/** What a key does to a list. */
export type KeyAction = "cancel" | "submit" | "up" | "down" | "toggle" | "erase" | { typed: string } | null;

/** A list as the person sees it: what is highlighted, ticked and typed. The values it holds are the question's, so a tick survives a change of filter. */
export class ListModel<V extends string> {
  private cursor = 0;
  private filter = "";
  private readonly ticked: Set<V>;
  private error: string | null = null;

  private readonly question: PickQuestion<V>;

  constructor(question: PickQuestion<V>) {
    this.question = question;
    this.ticked = new Set(question.ticked);
  }

  /** Does what the key's `action` does. Typing and erasing edit the filter, which a plain list does not have: for it they do nothing. */
  press(action: Exclude<KeyAction, "cancel" | "submit" | null>): void {
    this.error = null;
    const shown = this.matches();
    const editsFilter = action === "erase" || typeof action === "object";
    if (editsFilter && !this.question.filter) return;
    if (action === "up") this.cursor = shown.length === 0 ? 0 : (this.cursor + shown.length - 1) % shown.length;
    else if (action === "down") this.cursor = shown.length === 0 ? 0 : (this.cursor + 1) % shown.length;
    else if (action === "toggle") this.toggle(shown[this.cursor]);
    else this.edit(action === "erase" ? this.filter.slice(0, -1) : this.filter + action.typed);
  }

  /** The choices the filter lets through, in the list's order. */
  matches(): readonly Choice<V>[] {
    const needle = this.filter.toLowerCase();
    return needle === "" ? this.question.choices : this.question.choices.filter(({ label, value }) => `${label}\n${value}`.toLowerCase().includes(needle));
  }

  private toggle(choice: Choice<V> | undefined): void {
    if (choice === undefined) return;
    if (!this.ticked.delete(choice.value)) this.ticked.add(choice.value);
  }

  private edit(filter: string): void {
    this.filter = filter;
    this.cursor = 0;
  }

  /** The ticked values in the list's order; a required list with none ticked says so and returns null. */
  submit(): V[] | null {
    const picked = this.question.choices.filter(({ value }) => this.ticked.has(value)).map(({ value }) => value);
    if (picked.length === 0 && this.question.required) {
      this.error = NONE_TICKED;
      return null;
    }
    return picked;
  }

  /** The lines of the open list, at most `rows` choices of it: the message, the filter, the window of choices, and the hint. */
  frame(rows: number): string[] {
    const shown = this.matches();
    const top = Math.min(Math.max(0, this.cursor - Math.floor(rows / 2)), Math.max(0, shown.length - rows));
    const lines = [this.question.message, ...this.searchLines(shown)];
    if (shown.length === 0) lines.push("  No match: Backspace widens the search.");
    if (top > 0) lines.push(`  ${marks.more} ${top} more above`);
    lines.push(...shown.slice(top, top + rows).map((choice, at) => this.row(choice, top + at)));
    if (top + rows < shown.length) lines.push(`  ${marks.more} ${shown.length - top - rows} more below`);
    if (this.error !== null) lines.push(this.error);
    lines.push(this.question.filter ? FILTER_HINT : HINT);
    return lines;
  }

  /** The search line of a filtered list, with how many of the choices it lets through when that is not all of them (`shown`); none for a plain list. */
  private searchLines(shown: readonly Choice<V>[]): string[] {
    if (!this.question.filter) return [];
    return [`Search: ${this.filter}${shown.length === this.question.choices.length ? "" : ` (${shown.length === 1 ? "1 match" : `${shown.length} matches`})`}`];
  }

  /** The line of `choice`, at `position` in what the filter lets through. */
  private row(choice: Choice<V>, position: number): string {
    const { value, label, hint } = choice;
    return `${position === this.cursor ? marks.pointer : " "} ${this.ticked.has(value) ? marks.on : marks.off} ${label}${hint === undefined ? "" : `  ${hint}`}`;
  }

  /** The one line a finished list leaves behind: the message and the labels of `picked`, the values ticked. */
  summary(picked: readonly V[]): string {
    const labels = this.question.choices.filter(({ value }) => picked.includes(value)).map(({ label }) => label);
    return `${this.question.message}  ${labels.length === 0 ? "none" : labels.length <= LABELS_SHOWN ? labels.join(", ") : `${labels.length} selected`}`;
  }
}
