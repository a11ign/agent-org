// @ts-check
// module: the arguments of `agent-org mcp`'s tools (A11-467) -- their JSON Schema pieces and their checks, PURE
//
// A client may send anything, whatever the schema says. Each tool reads its arguments through these, which THROW a sentence that names the argument; the transport answers a throw as the tool's refusal.
import type { ToolAnswer } from "./protocol.ts";

/** A ticket's key as the board's routes take it: letters, digits, `_` and `-`, such as `A11-467`. */
const TICKET_KEY = /^[A-Za-z0-9_-]+$/;

export type Args = Readonly<Record<string, unknown>>;

/** The schema of an object tool input with `properties`, of which `required` must be given. */
export const objectSchema = (properties: Readonly<Record<string, unknown>>, required: readonly string[] = []) =>
  ({ type: "object", properties, ...(required.length === 0 ? {} : { required }), additionalProperties: false });

export const DETAIL_SCHEMA = {
  type: "boolean",
  description: "true answers the full record the board holds as JSON in place of the short summary; a record over 200 KB is trimmed to fit, and its `omitted` says how many items it dropped and how to read them",
} as const;
export const KEY_SCHEMA = { type: "string", description: "the ticket's key, such as A11-467" } as const;
export const CONFIRM_SCHEMA = { type: "boolean", description: "must be true: this changes work that is under way, so it is never done on a default" } as const;

/** `args[name]` as a ticket key. THROWS when it is missing or not a key. */
export const keyArg = (args: Args, name = "key"): string => checkedKey(args[name], name);

/** `value` as a ticket key, named `name` in the refusal. THROWS when it is not a key. */
function checkedKey(value: unknown, name: string): string {
  if (typeof value !== "string" || !TICKET_KEY.test(value)) throw new Error(`${name} must be a ticket's key, such as A11-467`);
  return value;
}

/** `args[name]` as a non-empty string. THROWS when it is missing or empty. */
export function textArg(args: Args, name: string): string {
  const value = args[name];
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${name} must be a non-empty string`);
  return value;
}

const isString = (value: unknown): value is string => typeof value === "string";
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";

/** `args[name]` as a string, or undefined when it is not given. THROWS when it is given and is not a string. */
export const optionalText = (args: Args, name: string): string | undefined => optionalOf(args, name, isString, "a string");

/** `args[name]` when it is given and is a `what` (by `check`), undefined when it is not given. THROWS when it is given and is not one. */
function optionalOf<T>(args: Args, name: string, check: (value: unknown) => value is T, what: string): T | undefined {
  const value = args[name];
  if (value === undefined) return undefined;
  if (!check(value)) throw new Error(`${name} must be ${what}`);
  return value;
}

/** `args[name]` as true or false, or undefined when it is not given. THROWS when it is given and is neither. */
export const optionalFlag = (args: Args, name: string): boolean | undefined => optionalOf(args, name, isBoolean, "true or false");

/** `args[name]` as a whole number of at least 1, or undefined when it is not given. THROWS when it is given and is not one. */
export const optionalPositive = (args: Args, name: string): number | undefined =>
  optionalOf(args, name, (value): value is number => Number.isInteger(value) && (value as number) >= 1, "a whole number of at least 1");

/** The refusal of an action that needs `confirm: true` and was not given it, or null when it was: one sentence for every tool that needs it. PURE. */
export function confirmRefusal(args: Args, what: string): ToolAnswer | null {
  return optionalFlag(args, "confirm") === true ? null : { text: `refused: ${what} needs confirm: true, so it is never done by a default or a guess`, isError: true };
}

/** Whether the call asked for the full record. */
export const wantsDetail = (args: Args): boolean => optionalFlag(args, "detail") === true;

/** `args[name]` as a list of ticket keys, at least one. THROWS when it is not. */
export function keysArg(args: Args, name = "keys"): string[] {
  const value = args[name];
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${name} must be a list of one or more ticket keys`);
  return value.map((key: unknown, index) => checkedKey(key, `${name}[${index}]`));
}

/** The schema of a time argument: an ISO time, or a duration back from now. */
export const timeSchema = (what: string) => ({ type: "string", description: `${what}: an ISO time, or a duration back from now such as 30m, 2h or 1d` }) as const;

/**
 * A time `args[name]` names: an ISO time, or a duration back from `now` such as `30m`, `2h` or `1d`; undefined when it is not given. THROWS a sentence for anything else. PURE.
 */
export function timeArg(args: Args, name: string, now: number): number | undefined {
  const value = optionalText(args, name);
  if (value === undefined) return undefined;
  const span = /^(\d+)\s*(m|min|h|d)$/.exec(value.trim());
  if (span !== null) {
    const unit = { m: 60_000, min: 60_000, h: 3_600_000, d: 86_400_000 }[span[2] as "m" | "min" | "h" | "d"];
    return now - Number(span[1]) * unit;
  }
  const at = Date.parse(value);
  if (Number.isNaN(at)) throw new Error(`${name} must be an ISO time, such as 2026-12-04T18:00:00Z, or a duration back from now, such as 30m, 2h or 1d`);
  return at;
}
