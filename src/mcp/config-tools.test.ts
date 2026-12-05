// no-token: none -- the board is a fake in memory, and the set route is served as it is over a host file in a temporary folder and the fake tracker; no instance, tracker or network is reached
// A11-504: config reads a host setting by dotted path, masked, and says what puts it in force; with set it previews, or with confirm: true records the decision and writes one key
import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { createFakeTracker, fakeTicket } from "../plugins/fakes/tracker.ts";
import type { KeyRow, KeysRead } from "../ticket-mode/settings-key-route.ts";
import { settingsKeyRoute } from "../ticket-mode/settings-key-route.ts";
import type { TicketSource } from "../ticket-mode/source.ts";
// eslint-disable-next-line clean-code/no-duplication -- import list: the rule matches statement shape, and imports are not duplicated logic
import { decisionsOf } from "../ticket-mode/ticket-decisions.ts";
import { CONCISE_BYTES } from "./cap.ts";
import { BOARD_START, configTools } from "./config-tools.ts";
import { fakeBoard, type Routes } from "./fake-board.test.support.ts";

const LABEL = "tickets.providers.tracker.ticketLabel";
const row = (over: Partial<KeyRow> & Pick<KeyRow, "key">): KeyRow =>
  ({ file: "host.json", value: "not set", source: "host.json", state: "not set", masked: false, applies: "board", inForce: "in force after the board restarts: ticket:serve and ticket:ui.", why: null, ...over });

/** `config` over a board whose keys route answers `read` for any path, and the calls it was sent. */
async function readWith(args: Record<string, unknown>, read: KeysRead) {
  const board = fakeBoard({ [`GET /api/settings/keys${args.path === undefined ? "" : `?path=${encodeURIComponent(String(args.path))}`}`]: read as unknown as Routes[string] });
  const [tool] = configTools({ board });
  return { ...(await tool.call(args)), calls: board.calls };
}

test("answers the masked row: a key path reads as set and masked, as the route answered it, one line per row", async () => {
  const read: KeysRead = { path: "tickets.providers.tracker.key", near: [], rows: [row({ key: "tickets.providers.tracker.key.path", value: "set (masked; the file exists)", masked: true })] };
  const { text, isError, calls } = await readWith({ path: "tickets.providers.tracker.key" }, read);
  assert.equal(isError, undefined);
  assert.equal(text, ["1 setting at tickets.providers.tracker.key:", "tickets.providers.tracker.key.path = set (masked; the file exists) (host.json)", BOARD_START].join("\n"));
  assert.deepEqual(calls, [{ method: "GET", path: "/api/settings/keys?path=tickets.providers.tracker.key" }]);
});

test("a key read only when the board starts says so and names restart_board; a unit's key says restart_board alone does not; many rows say each once, within the cap", async () => {
  const one = await readWith({ path: LABEL }, { path: LABEL, near: [], rows: [row({ key: LABEL })] });
  assert.match(one.text, /\nread only when the board starts: restart_board puts a change in force$/);
  const unit = row({ key: "units.prefix", applies: "unit", inForce: "in force after you reinstall and restart the units this machine installs." });
  const many: KeysRead = { path: null, near: [], rows: [...Array.from({ length: 80 }, (_, n) => row({ key: `tickets.k${n}` })), unit] };
  const { text } = await readWith({}, many);
  assert.ok(Buffer.byteLength(text, "utf8") <= CONCISE_BYTES, "within the cap");
  assert.match(text, /^81 settings:\n/);
  assert.match(text, /and \d+ more: call again with detail: true for all of them\n80 of these: read only when the board starts: restart_board puts a change in force\n1 of these: in force after you reinstall and restart the units this machine installs\. restart_board alone does not put it in force$/);
});

test("a path that names nothing says so, with the keys that start alike; detail answers the rows as JSON", async () => {
  const { text } = await readWith({ path: "tickets.nope" }, { path: "tickets.nope", near: ["tickets.drafts", "tickets.max"], rows: [] });
  assert.equal(text, "no setting at tickets.nope; keys that start alike: tickets.drafts, tickets.max");
  const read: KeysRead = { path: LABEL, near: [], rows: [row({ key: LABEL })] };
  assert.deepEqual(JSON.parse((await readWith({ path: LABEL, detail: true }, read)).text), read);
});

/** `config` over the board's own set route, served as it is over a host file in a folder and the fake tracker holding A11-504. */
function overSetRoute() {
  const dir = tmpDir("config-tools-");
  const hostPath = join(dir, "host.json");
  writeFileSync(hostPath, `${JSON.stringify({ clones: { "agent-org": "/r/agent-org" }, stateDir: join(dir, "state"), tickets: { port: 4747, uiPort: 4748, providers: { tracker: { provider: "linear" } } } }, null, 2)}\n`, { mode: 0o600 });
  chmodSync(hostPath, 0o600);
  const tracker = createFakeTracker([fakeTicket("A11-504", { team: "A11" })]);
  const deps = { hostPath, exists: existsSync, decision: { source: tracker as TicketSource, now: () => new Date(2026, 11, 5).getTime() }, view: async () => { throw new Error("not read"); } };
  const board = fakeBoard({ "POST /api/settings/set": async (body) => (await settingsKeyRoute(deps, "POST", "/api/settings/set", body, new URLSearchParams()))! });
  const [tool] = configTools({ board });
  return { hostPath, tracker, tool, board };
}

test("a set: with confirm: true the decision is recorded, the key written, and the answer names the Decisions entry, the backup and restart_board", async () => {
  const { hostPath, tracker, tool, board } = overSetRoute();
  const { text, isError } = await tool.call({ path: LABEL, set: "Ticket mode", ticket: "A11-504", reason: "file_ticket refused every call", who: "the chairman", confirm: true });
  assert.equal(isError, undefined, text);
  assert.equal(text, [`set ${LABEL} in host.json from not set to Ticket mode`, `recorded the decision in A11-504's Decisions under "## Decisions (the chairman, 2026-12-05)"; the old file is kept at ${hostPath}.bak`,
    "read only when the board starts: run restart_board to put it in force"].join("\n"));
  assert.deepEqual(board.calls, [{ method: "POST", path: "/api/settings/set", body: { key: LABEL, value: "Ticket mode", ticket: "A11-504", reason: "file_ticket refused every call", who: "the chairman", confirm: true } }]);
  assert.equal(JSON.parse(readFileSync(hostPath, "utf8")).tickets.providers.tracker.ticketLabel, "Ticket mode");
  assert.match(decisionsOf(tracker.ticketOf("A11-504")?.description ?? "") ?? "", /Set `tickets\.providers\.tracker\.ticketLabel` in host\.json from `not set` to `Ticket mode`: file_ticket refused every call/);
});

test("a set without confirm: true previews: the route is called, nothing is written, and the answer says how to confirm", async () => {
  const { hostPath, tool } = overSetRoute();
  const before = readFileSync(hostPath, "utf8");
  const { text, isError } = await tool.call({ path: LABEL, set: "Ticket mode", ticket: "A11-504" });
  assert.equal(isError, undefined);
  assert.equal(text, [`would set ${LABEL} in host.json from not set to Ticket mode`, "in force after the board restarts: ticket:serve and ticket:ui.",
    "nothing written: call again with confirm: true, which records the change in A11-504's Decisions first"].join("\n"));
  assert.equal(readFileSync(hostPath, "utf8"), before);
});

test("a set the readers refuse answers the route's sentence as a refusal, and writes nothing", async () => {
  const { hostPath, tool } = overSetRoute();
  const before = readFileSync(hostPath, "utf8");
  const { text, isError } = await tool.call({ path: "tickets.providers.tracker.provider", set: "nope", ticket: "A11-504", confirm: true });
  assert.equal(isError, true);
  assert.match(text, /: nothing was written, and no decision was recorded$/);
  assert.equal(readFileSync(hostPath, "utf8"), before);
});

test("a set needs a path and a ticket, refused before the board is called", async () => {
  const { tool, board } = overSetRoute();
  assert.deepEqual(await tool.call({ set: "x", ticket: "A11-504" }), { text: "path must be a non-empty string", isError: true });
  assert.deepEqual(await tool.call({ path: LABEL, set: "x" }), { text: "ticket must be a ticket's key, such as A11-467", isError: true });
  assert.deepEqual(board.calls, []);
});
