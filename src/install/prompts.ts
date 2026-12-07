// module: the questions onboard asks at a terminal that a line of typing cannot answer well (A11-186) -- pick several from a list, answer yes or no, edit a prefilled line
//
// THE SEAM IS THREE CALLS, so `onboard-repos.ts` imports no library and its tests stub `Prompts` with a script. `clackPrompts` is the one implementation. A yes or no and a prefilled line are `@clack/prompts` 1.8.1's,
// made with `withGuide: false`, so their output is plain lines with no bar down the left (A11-185's readable style).
//
// A LIST IS AGENT-ORG'S OWN (A11-222), for both kinds, because clack's cannot be made to read as a picker: its filtered list ticks with Space only after an arrow key has moved (before that Space is typed into the filter, so Tab
// was the only key) and it hard-codes its hint lines. The keys here are the convention of every terminal picker: arrows move, SPACE TICKS AND UNTICKS THE HIGHLIGHTED ITEM ALWAYS (a filter never takes a space: a repository's
// name has none), Enter confirms. In a filtered list printable keys edit the filter and Backspace deletes; Tab ticks as well. It reads Node's own `readline` keypresses, which are the same in macOS Terminal, iTerm and Linux
// terminals, and draws ASCII marks where the terminal has no Unicode. A cancel (Ctrl-C or Esc) is thrown as {@link PromptCancelled}.
import { createInterface, emitKeypressEvents, type Key } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { confirm, isCancel, text } from "@clack/prompts";
import { ListModel, marks, type KeyAction } from "./list-model.ts";

/** One line of a list: what it answers, how it reads, and a hint shown beside it. */
export type Choice<V> = Readonly<{ value: V; label: string; hint?: string }>;

/** A list to pick from: those in `ticked` start ticked, `filter` lets the person type to narrow it, and `required` refuses an empty answer. */
export type PickQuestion<V extends string> = Readonly<{ message: string; choices: readonly Choice<V>[]; ticked: readonly V[]; filter: boolean; required: boolean }>;

export interface Prompts {
  /** Pick any number of the choices. @returns the ticked values, in the list's order */
  pickMany<V extends string>(question: PickQuestion<V>): Promise<V[]>;
  confirm(question: { message: string; initial: boolean }): Promise<boolean>;
  /** A line that starts as `initial`: enter accepts it. */
  text(question: { message: string; initial: string }): Promise<string>;
}

/** The person stopped a prompt (Ctrl-C or Esc). */
export class PromptCancelled extends Error {
  constructor() {
    super("the prompt was cancelled");
  }
}

/** The most choices drawn at once; a longer list scrolls with the highlight. */
const WINDOW = 10;

type Streams = Readonly<{ input?: Readable; output?: Writable }>;

/** The prompts: lists of agent-org's own, and clack's yes or no and prefilled line, on this process's terminal unless `streams` name others (a test drives them with key bytes). */
export function clackPrompts(streams: Streams = {}): Prompts {
  const common = { ...streams, withGuide: false };
  return {
    pickMany: (question) => pickMany(question, streams),
    async confirm({ message, initial }) {
      return answered<boolean>(await confirm({ ...common, message, initialValue: initial }));
    },
    async text({ message, initial }) {
      return answered<string>(await text({ ...common, message, initialValue: initial, defaultValue: initial }));
    },
  };
}

/** The answer of a prompt, or {@link PromptCancelled} when it was cancelled. */
function answered<T>(value: unknown): T {
  if (isCancel(value)) throw new PromptCancelled();
  return value as T;
}

/** One list, asked on `streams` (this process's terminal unless a test names others). */
function pickMany<V extends string>(question: PickQuestion<V>, streams: Streams): Promise<V[]> {
  const input = streams.input ?? process.stdin;
  const output = streams.output ?? process.stdout;
  const model = new ListModel(question);
  const rows = Math.max(3, Math.min(WINDOW, ((output as Writable & { rows?: number }).rows ?? 24) - 6));
  return new Promise<V[]>((resolve, reject) => {
    // The interface only turns the stream into keypresses (and, on a terminal, raw mode); with no `output` it echoes nothing.
    const lines = createInterface({ input, tabSize: 1, prompt: "", escapeCodeTimeout: 50, terminal: true });
    emitKeypressEvents(input, lines);
    if ((input as Readable & { isTTY?: boolean }).isTTY) (input as Readable & { setRawMode?: (mode: boolean) => void }).setRawMode?.(true);
    let drawn = 0;
    const show = (frame: readonly string[]): void => {
      redraw(output, frame, drawn);
      drawn = frame.length;
    };
    const finish = (settle: () => void, last: string): void => {
      input.off("keypress", onKey);
      lines.close();
      redraw(output, [last], drawn);
      settle();
    };
    function onKey(str: string | undefined, key: Key | undefined): void {
      const action = actionOf(str, key);
      if (action === "cancel") return finish(() => reject(new PromptCancelled()), `${question.message}  cancelled`);
      if (action === "submit") return answerOrRedraw();
      if (action !== null) model.press(action);
      show(model.frame(rows));
    }
    function answerOrRedraw(): void {
      const picked = model.submit();
      if (picked !== null) return finish(() => resolve(picked), model.summary(picked));
      show(model.frame(rows));
    }
    input.on("keypress", onKey);
    show(model.frame(rows));
  });
}

function actionOf(str: string | undefined, key: Key | undefined): KeyAction {
  if (key?.ctrl && key.name === "c") return "cancel";
  switch (key?.name) {
    case "escape": return "cancel";
    case "return": case "enter": return "submit";
    case "up": return "up";
    case "down": return "down";
    case "space": case "tab": return "toggle";
    case "backspace": return "erase";
    default: break;
  }
  const printable = str !== undefined && str.length === 1 && str >= " " && str !== "\x7f" && !key?.ctrl && !key?.meta;
  return printable ? { typed: str } : null;
}

/** Draws `lines` over the `drawn` lines before them. */
function redraw(output: Writable, lines: readonly string[], drawn: number): void {
  const columns = (output as Writable & { columns?: number }).columns ?? 80;
  const fit = (line: string): string => (line.length >= columns ? `${line.slice(0, Math.max(1, columns - 2))}${marks.more}` : line);
  output.write(`${drawn > 0 ? `\x1b[${drawn}A` : ""}\r\x1b[J${lines.map((line) => `${fit(line)}\n`).join("")}`);
}
