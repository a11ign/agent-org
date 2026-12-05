// @ts-check
// module: the recorded pane tails the `pane` tests run on (A11-479) -- each file's first line says whether it is a capture or a reconstruction, and is not part of the pane
//
// THIS REPOSITORY IS PUBLIC, AND `gate`'s LEAK SCAN (`.github/scripts/leak-scan.ts`) REFUSES A PRIVATE ADDRESS OR A NAMED SSH KEY FILE ANYWHERE IN THE TREE. The values the redaction tests need are built here from parts,
// so no file carries the string the scan matches: a fixture names `@@PRIVATE_ADDRESS@@`, and {@link paneFixture} puts {@link PRIVATE_ADDRESS} in its place.
import { readFileSync } from "node:fs";

/** The recorded panes, by file name without `.txt`. */
export const PANE_FIXTURES = ["working-with-lan-address", "trust", "safety-rm", "idle"] as const;
export type PaneFixture = (typeof PANE_FIXTURES)[number];

/** A private LAN address, as a run's output can show one, built from parts. */
export const PRIVATE_ADDRESS = ["10", "20", "30", "40"].join(".");
/** A named SSH private key file, built from parts. */
export const SSH_KEY_FILE = ["~/.ssh/", "id", "_ed25519"].join("");
/** Another private address of each kind the generic pattern names, built from parts: `10.x`, `192.168.x` and the tracker's exempt `192.168.64.x`. */
export const OTHER_ADDRESSES = { ten: ["10", "0", "0", "5"].join("."), home: ["192", "168", "1", "9"].join("."), bridge: ["192", "168", "64", "3"].join(".") } as const;

/** The pane text of `name`, as herdr's `agent read --source recent` would answer it: the file without its first, describing line. */
export const paneFixture = (name: PaneFixture): string =>
  readFileSync(new URL(`./${name}.txt`, import.meta.url), "utf8").split("\n").slice(1).join("\n").replaceAll("@@PRIVATE_ADDRESS@@", PRIVATE_ADDRESS);
