// no-token: none -- the host file is in a temporary folder and the tracker is the fake in memory; nothing is spawned and no network is reached
// A11-504: a host setting is read by dotted path with secrets and key paths masked, and one key of host.json is set: the decision recorded first, the old file backed up, the mode kept, and a refused value changing nothing
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../lib/tmp-fixture.ts";
import { createFakeTracker, fakeTicket } from "../plugins/fakes/tracker.ts";
import { holdDecisions, releaseDecisions } from "./decisions-lock.ts";
import { readSettingsView } from "./settings-read.ts";
import { type KeySet, type KeysRead, settingsKeyRoute, type SettingsKeyDeps } from "./settings-key-route.ts";
import { parseTicketSettings } from "./settings.ts";
import type { TicketSource } from "./source.ts";
import { decisionsOf } from "./ticket-decisions.ts";

const NOW = new Date(2026, 11, 5, 12).getTime();
const HEADING = "## Decisions (the chairman, 2026-12-05)";
const LABEL = "tickets.providers.tracker.ticketLabel";
const KEY_PATH = "tickets.providers.tracker.key.path";

/** A ticket-only host file (no `primary`), whose tracker reads its key from `keyFile`, at mode 600 as the real one is. */
const hostText = (dir: string, keyFile: string) => `{
  "clones": { "agent-org": "/r/agent-org" },
  "stateDir": "${join(dir, "state")}",
  "tickets": {
    "port": 4747,
    "uiPort": 4748,
    "providers": { "tracker": { "provider": "linear", "key": { "path": "${keyFile}" } } }
  }
}
`;

/** A host file, a key file that exists, the fake tracker holding A11-504, and the routes over them. */
function setup() {
  const dir = tmpDir("settings-key-route-");
  const hostPath = join(dir, "host.json");
  const keyFile = join(dir, "linear.key");
  writeFileSync(keyFile, "lin_api_SECRET_NEVER_READ", { mode: 0o600 });
  writeFileSync(hostPath, hostText(dir, keyFile), { mode: 0o600 });
  chmodSync(hostPath, 0o600);
  const tracker = createFakeTracker([fakeTicket("A11-504", { team: "A11", description: "## Problem\n\nNo ssh.\n" })]);
  const queuePath = join(dir, "queue.json");
  const deps: SettingsKeyDeps = {
    hostPath, queuePath, exists: existsSync, decision: { source: tracker as TicketSource, now: () => NOW },
    view: () => readSettingsView({ hostPath, settings: parseTicketSettings(JSON.parse(readFileSync(hostPath, "utf8"))), queuePath, queueMax: 3, choicePath: join(dir, "choice.json"), pluginRecord: join(dir, "none.json") }),
  };
  const read = async (path?: string) => {
    const answer = await settingsKeyRoute(deps, "GET", "/api/settings/keys", {}, new URLSearchParams(path === undefined ? {} : { path }));
    assert.ok(answer);
    return answer as [number, KeysRead];
  };
  const set = async (body: Record<string, unknown>) => {
    const answer = await settingsKeyRoute(deps, "POST", "/api/settings/set", body, new URLSearchParams());
    assert.ok(answer);
    return answer as [number, KeySet | { error: string }];
  };
  return { dir, hostPath, keyFile, tracker, deps, read, set };
}

test("masks a keyPath and a secret: a key file's path never leaves the route, only whether it is set and the file exists", async () => {
  const { read, keyFile } = setup();
  const [status, answer] = await read("tickets.providers.tracker");
  assert.equal(status, 200);
  const row = answer.rows.find(({ key }) => key === KEY_PATH);
  assert.deepEqual([row?.value, row?.masked, row?.source], ["set (masked; the file exists)", true, "host.json"]);
  assert.ok(!JSON.stringify(answer).includes(keyFile), "the key file's path is in no field of the answer");
  assert.ok(!JSON.stringify(answer).includes("lin_api_SECRET"), "the key file's contents are in no field of the answer");
  const label = answer.rows.find(({ key }) => key === LABEL);
  assert.deepEqual([label?.value, label?.masked, label?.applies], ["not set", false, "board"], "an ordinary key reads as the page shows it, with when a change is in force");
});

test("a read by dotted path answers the key and what sits under it, every row with none, and the near keys for a path that names nothing", async () => {
  const { read } = setup();
  const [, one] = await read(LABEL);
  assert.deepEqual(one.rows.map(({ key }) => key), [LABEL]);
  const [, all] = await read();
  assert.ok(all.rows.length > one.rows.length && all.path === null);
  const [, none] = await read("tickets.providers.trackr");
  assert.deepEqual(none.rows, []);
  assert.ok(none.near.length > 0 && none.near.length <= 5 && none.near.every((key) => key.startsWith("tickets.")), JSON.stringify(none.near));
});

test("set records, backs up, keeps the mode: the old and new value in the ticket's Decisions first, then host.json written with its backup", async () => {
  const { set, hostPath, tracker } = setup();
  const before = readFileSync(hostPath, "utf8");
  let decisionsWhenWritten = "";
  const recorded = tracker.updateTicketText!.bind(tracker);
  tracker.updateTicketText = async (key, text) => {
    assert.equal(readFileSync(hostPath, "utf8"), before, "host.json is not yet written when the decision is recorded");
    await recorded(key, text);
    decisionsWhenWritten = decisionsOf(text.description ?? "") ?? "";
  };
  const [status, answer] = await set({ key: LABEL, value: "Ticket mode", ticket: "A11-504", reason: "file_ticket refused every call", who: "the chairman", confirm: true });
  assert.equal(status, 200, JSON.stringify(answer));
  assert.deepEqual(answer, { key: LABEL, old: "not set", new: "Ticket mode", changed: true, applies: "board", inForce: "in force after the board restarts: ticket:serve and ticket:ui.", dangerous: null,
    ticket: "A11-504", written: true, heading: HEADING, backup: `${hostPath}.bak` });
  assert.equal(decisionsWhenWritten, `${HEADING}\n\n* **Decision:** Set \`${LABEL}\` in host.json from \`not set\` to \`Ticket mode\`: file_ticket refused every call`);
  assert.equal(JSON.parse(readFileSync(hostPath, "utf8")).tickets.providers.tracker.ticketLabel, "Ticket mode");
  assert.equal(readFileSync(`${hostPath}.bak`, "utf8"), before, "the backup holds the old bytes");
  assert.equal(statSync(hostPath).mode & 0o777, 0o600, "host.json keeps its mode");
});

test("a schema refusal changes nothing: the readers' sentence, the file's bytes as they were, no backup and no decision", async () => {
  const { set, hostPath, tracker } = setup();
  const before = readFileSync(hostPath, "utf8");
  const [status, answer] = await set({ key: "tickets.max", value: 0, ticket: "A11-504", confirm: true });
  assert.equal(status, 400);
  assert.match((answer as { error: string }).error, /tickets\.max.*: nothing was written, and no decision was recorded$/);
  const [typed] = await set({ key: "tickets.herdrSession", value: "a name with spaces", ticket: "A11-504", confirm: true });
  assert.equal(typed, 400, "a value the readers refuse by name is refused too");
  assert.equal(readFileSync(hostPath, "utf8"), before);
  assert.equal(existsSync(`${hostPath}.bak`), false, "no backup is written");
  assert.equal(decisionsOf(tracker.ticketOf("A11-504")?.description ?? ""), null, "no decision is recorded");
});

test("without confirm: true a set is a preview: nothing written, nothing recorded; a value the key already holds writes nothing either", async () => {
  const { set, hostPath, tracker } = setup();
  const before = readFileSync(hostPath, "utf8");
  const [status, answer] = await set({ key: LABEL, value: "Ticket mode", ticket: "A11-504" });
  assert.equal(status, 200);
  assert.deepEqual([(answer as KeySet).written, (answer as KeySet).old, (answer as KeySet).new], [false, "not set", "Ticket mode"]);
  assert.equal(readFileSync(hostPath, "utf8"), before);
  await set({ key: LABEL, value: "Ticket mode", ticket: "A11-504", confirm: true });
  const [, again] = await set({ key: LABEL, value: "Ticket mode", ticket: "A11-504", confirm: true });
  assert.deepEqual([(again as KeySet).changed, (again as KeySet).written], [false, false]);
  assert.equal((decisionsOf(tracker.ticketOf("A11-504")?.description ?? "") ?? "").match(/\*\*Decision:\*\*/g)?.length, 1, "the unchanged set recorded nothing more");
});

test("a set of a key path is masked in the answer and in the Decisions entry: the path is never written into a ticket", async () => {
  const { set, dir, keyFile, tracker } = setup();
  const moved = join(dir, "moved.key");
  const [status, answer] = await set({ key: KEY_PATH, value: moved, ticket: "A11-504", confirm: true });
  assert.equal(status, 200, JSON.stringify(answer));
  assert.deepEqual([(answer as KeySet).old, (answer as KeySet).new], ["set (masked; the file exists)", "set (masked; the file is missing)"]);
  const description = tracker.ticketOf("A11-504")?.description ?? "";
  assert.ok(!description.includes(keyFile) && !description.includes(moved), "neither path is in the ticket");
  assert.ok(!JSON.stringify(answer).includes(moved) && !JSON.stringify(answer).includes(keyFile), "neither path is in the answer");
});

test("a plugin's own setting the page keeps read-only is set with plugins: true, as agent-org plugin sets it, and masked: the tracker's key object", async () => {
  const { set, dir, hostPath, keyFile, tracker } = setup();
  const moved = join(dir, "moved.key");
  const [status, answer] = await set({ key: "tickets.providers.tracker.key", value: { path: moved }, ticket: "A11-504", confirm: true });
  assert.equal(status, 200, JSON.stringify(answer));
  assert.deepEqual(JSON.parse(readFileSync(hostPath, "utf8")).tickets.providers.tracker.key, { path: moved });
  assert.deepEqual([(answer as KeySet).old, (answer as KeySet).new, (answer as KeySet).written], ["set (masked)", "set (masked)", true]);
  const description = tracker.ticketOf("A11-504")?.description ?? "";
  assert.ok(![description, JSON.stringify(answer)].some((text) => text.includes(keyFile) || text.includes(moved)), "neither path is in the ticket or the answer");
});

test("a plugin's block, its provider and enabled, and the exposure block are agent-org plugin's: refused, nothing written and nothing recorded", async () => {
  const { set, hostPath, tracker } = setup();
  const before = readFileSync(hostPath, "utf8");
  for (const [key, value] of [["tickets.providers.tracker.provider", "github-issues"], ["tickets.providers.publish.enabled", true], ["tickets.providers.tracker", {}],
    ["tickets.providers.exposure.port", 4800]] as const) {
    const [status, answer] = await set({ key, value, ticket: "A11-504", confirm: true });
    assert.equal(status, 400, key);
    assert.equal((answer as { error: string }).error, `${key} is set by agent-org plugin, which takes the plugin's secret and tailnet steps: nothing was written, and no decision was recorded`);
  }
  assert.equal(readFileSync(hostPath, "utf8"), before);
  assert.equal(decisionsOf(tracker.ticketOf("A11-504")?.description ?? ""), null);
});

test("a decision that cannot be recorded writes nothing, and says so", async () => {
  const { set, hostPath } = setup();
  const before = readFileSync(hostPath, "utf8");
  assert.ok(holdDecisions("A11-504"));
  try {
    const [status, answer] = await set({ key: LABEL, value: "Ticket mode", ticket: "A11-504", confirm: true });
    assert.equal(status, 409);
    assert.match((answer as { error: string }).error, /; host\.json was not changed$/);
  } finally {
    releaseDecisions("A11-504");
  }
  const [missing, refusal] = await set({ key: LABEL, value: "Ticket mode", ticket: "A11-999", confirm: true });
  assert.equal(missing, 404);
  assert.match((refusal as { error: string }).error, /the tracker has no ticket A11-999; host\.json was not changed$/);
  assert.equal(readFileSync(hostPath, "utf8"), before);
  assert.equal(existsSync(`${hostPath}.bak`), false);
});

test("a malformed set is refused before anything is read, and a board with no settings deps serves neither route", async () => {
  const { set } = setup();
  for (const [body, said] of [[{ value: 1, ticket: "A11-504" }, /^key must be/], [{ key: LABEL, ticket: "A11-504" }, /^value must be/], [{ key: LABEL, value: "x" }, /^ticket must be/],
    [{ key: LABEL, value: "x", ticket: "A11-504", who: "a\nb" }, /^who is one line/]] as const) {
    const [status, answer] = await set(body);
    assert.equal(status, 400);
    assert.match((answer as { error: string }).error, said);
  }
  assert.equal(await settingsKeyRoute(undefined, "GET", "/api/settings/keys", {}, new URLSearchParams()), undefined);
});
