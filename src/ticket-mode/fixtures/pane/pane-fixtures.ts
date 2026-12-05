// @ts-check
// module: the recorded pane tails the `pane` tests run on (A11-479) -- each file's first line says whether it is a capture or a reconstruction, and is not part of the pane
import { readFileSync } from "node:fs";

/** The recorded panes, by file name without `.txt`. */
export const PANE_FIXTURES = ["working-with-lan-address", "trust", "safety-rm", "idle"] as const;
export type PaneFixture = (typeof PANE_FIXTURES)[number];

/** The pane text of `name`, as herdr's `agent read --source recent` would answer it: the file without its first, describing line. */
export const paneFixture = (name: PaneFixture): string => readFileSync(new URL(`./${name}.txt`, import.meta.url), "utf8").split("\n").slice(1).join("\n");
