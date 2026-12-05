import type { HandedEnv } from "./work-tick.ts";

/** The variables a tick hands down, kept in a record of the test's own instead of `process.env`, for the test to read back. */
export class HandedVars implements HandedEnv {
  private readonly vars: Record<string, string>;

  constructor(start: Record<string, string> = {}) {
    this.vars = { ...start };
  }

  /** The value handed down under `name`, or `undefined` when none is. */
  get(name: string): string | undefined {
    return this.vars[name];
  }

  /** Hands `value` down under `name`. */
  set(name: string, value: string): void {
    this.vars[name] = value;
  }

  /** Hands nothing down under `name`. */
  unset(name: string): void {
    delete this.vars[name];
  }
}
