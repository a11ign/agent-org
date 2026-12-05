// no-token: none -- reads source files from disk; nothing here reaches `gh`, `herdr` or `git`
/**
 * (agent-org#1066) THE GATE'S SOURCE AS ONE TEXT, FOR THE TESTS THAT PIN IT.
 *
 * 32 test files read `src/work-gate.ts` and pin a declaration, a slice or an occurrence count in it, so a split of the gate (a11ign#5152) could go
 * no lower than 1,285 lines with the suite unchanged. A pin on the gate's text is a pin on the gate's MODULE SET: `src/work-gate.ts` followed by
 * every non-test file under `src/work-gate/`. A reader calls this in place of `readFileSync` on the one file, so moving code from the entry into
 * `src/work-gate/` does not move it out of what the tests read. The walk itself is `moduleSource`'s, in `source-text-reads.ts`.
 *
 * Test files under `src/work-gate/` are NOT part of the set: they are not the gate's source, and a count or an absence pinned on the gate would
 * otherwise see the pin's own text (`no-search-reads.test.ts` walks the same directory with the same filter). Nothing outside `work-gate.ts` and
 * `work-gate/` is read, so a neighbour such as `work-gate-lane-reads.ts` stays out of a text that a test pins as absent.
 */
import { moduleSource } from "./source-text-reads.ts";

/**
 * The text of the gate's own tick in `source`: `main` and the two functions it runs, `readGateTick` and `emitTick`, each from its declaration to
 * its closing brace. A test that pins what the tick calls reads this, not "everything after `main`", which also holds the definitions of the
 * functions the tick calls once each function stands below its caller (clean-code-book's `stepdown-order`).
 */
export function gateTickSource(source: string = workGateSource()): string {
  return ["main", "readGateTick", "emitTick"].map((name) => topLevelFunctionText(source, name)).join("\n");
}

/**
 * `src/work-gate.ts`, then each file under `src/work-gate/`, joined with a newline. `srcDir` is for a test that builds a fixture tree; every
 * caller of the real gate passes nothing.
 */
export function workGateSource(srcDir?: string): string {
  return moduleSource("work-gate.ts", srcDir);
}

/** The text of the top-level function `name` in `source`, from `function name(` to the first line that is only `}`; a name with no such function throws. */
function topLevelFunctionText(source: string, name: string): string {
  const start = source.indexOf(`\nfunction ${name}(`);
  if (start < 0) throw new Error(`the gate's source has no top-level function ${name}`);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
}
