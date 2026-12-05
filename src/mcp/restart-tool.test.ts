// no-token: none -- the board is a fake in memory and the services are a stand-in: systemctl and launchctl are never run
// A11-504: restart_board needs confirm: true, is refused while any run is live (naming each), restarts the instance and then the page, and waits for the board to answer again
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ServiceState } from "../install/service.ts";
import { type Entry, liveRunsOf, type PublishRun, type Queue, type WriterRun } from "../ticket-mode/queue/queue-entries-and-outcomes.ts";
import { fakeBoard, type Routes } from "./fake-board.test.support.ts";
import { HEALTH_EVERY_MS, HEALTH_WAIT_MS, restartTools, type ServiceControl } from "./restart-tool.ts";

const entry = (key: string, phase: string, batch?: string): Entry => ({ ticket: { key }, phase, ...(batch === undefined ? {} : { batch }) } as unknown as Entry);
const writer = (id: string, phase: string, mode = "check"): WriterRun => ({ id, phase, mode } as unknown as WriterRun);

/** `GET /api/queue` as the board answers it: the entries, and `live`, every live run by the board's own rule (`liveRunsOf`). */
function queueRead(entries: Entry[], more: Partial<Pick<Queue, "writers" | "publish">> = {}) {
  const stored = { entries, max: 3, paused: false, ...more } as Queue;
  return { entries, max: 3, live: liveRunsOf(stored) };
}
const queue = (...entries: Entry[]) => queueRead(entries);

/** Services that record what was restarted, with the page in `page`'s state; `fail` names a service whose restart throws. */
function services(page: ServiceState = "running", fail?: "instance" | "ui"): ServiceControl & { restarted: string[] } {
  const restarted: string[] = [];
  return { restarted, state: () => page, restart: (name) => {
    if (name === fail) throw new Error(`systemctl --user restart agent-org-${name} failed`);
    restarted.push(name);
  } };
}

/** restart_board over a board with `routes`, `host` as its services, and a clock that moves only by the waits; the health route answers after `downFor` ms. */
function restartWith(routes: Routes, host: ServiceControl, downFor = 0) {
  let clock = 0;
  const board = fakeBoard({ ...routes, "GET /api/health": () => (clock >= downFor ? [200, {}] : [502, { error: "down" }]) });
  const [tool] = restartTools({ board, services: host, now: () => clock, sleep: async (ms) => { clock += ms; } });
  return { tool, board };
}

test("a restart refused while a run is live: it names each running and starting run, and restarts nothing", async () => {
  const host = services();
  const { tool } = restartWith({ "GET /api/queue": queue(entry("A11-1", "running"), entry("A11-2", "starting"), entry("A11-3", "queued"), entry("A11-4", "done")) }, host);
  const { text, isError } = await tool.call({ confirm: true });
  assert.equal(isError, true);
  assert.equal(text, "refused: 2 runs are live: A11-1 (running), A11-2 (starting). Nothing was restarted. pause stops new starts; call restart_board again once they finish.");
  assert.deepEqual(host.restarted, []);
});

test("a writer run of any mode and a publish run under way are live too, and a batch is one run named by its tickets", async () => {
  const host = services();
  const publish = { id: "p1", phase: "running", keys: ["A11-7"], prs: [], queuedAt: 0 } as unknown as PublishRun;
  const read = queueRead([entry("A11-8", "running", "b1"), entry("A11-9", "starting", "b1")], { writers: [writer("w1", "running"), writer("w2", "finished", "grill")], publish });
  const { text, isError } = await restartWith({ "GET /api/queue": read }, host).tool.call({ confirm: true });
  assert.equal(isError, true);
  assert.equal(text, "refused: 3 runs are live: A11-8+A11-9 (running), publish p1 (running), writer w1 (running). Nothing was restarted. pause stops new starts; call restart_board again once they finish.");
  assert.deepEqual(host.restarted, []);
});

test("a board that does not list its live runs (an older one) refuses the restart: its entries alone do not show writer or publish runs", async () => {
  const host = services();
  const { text, isError } = await restartWith({ "GET /api/queue": { entries: [], max: 3 } }, host).tool.call({ confirm: true });
  assert.equal(isError, true);
  assert.match(text, /^refused: the board's queue does not list its live runs \(it runs an agent-org older than this one\), so it cannot be told that no run is live\. Nothing was restarted\.$/);
  assert.deepEqual(host.restarted, []);
});

test("without confirm: true it is refused before the queue is read", async () => {
  const host = services();
  const { tool, board } = restartWith({ "GET /api/queue": queue() }, host);
  assert.deepEqual(await tool.call({}), { text: "refused: restarting the board needs confirm: true, so it is never done by a default or a guess", isError: true });
  assert.deepEqual([board.calls, host.restarted], [[], []]);
});

test("a queue that cannot be read refuses the restart: it cannot be told that no run is live", async () => {
  const host = services();
  const { tool } = restartWith({}, host);
  const { text, isError } = await tool.call({ confirm: true });
  assert.equal(isError, true);
  assert.match(text, /^refused: the board's queue cannot be read \(no route GET \/api\/queue\), so it cannot be told that no run is live\. Nothing was restarted\.$/);
  assert.deepEqual(host.restarted, []);
});

test("with no live run it restarts the instance, then the page, and waits for the board to answer again", async () => {
  const host = services();
  const { tool, board } = restartWith({ "GET /api/queue": queue(entry("A11-3", "queued")) }, host, 7_000);
  const { text, isError } = await tool.call({ confirm: true });
  assert.equal(isError, undefined);
  assert.equal(text, "restarted the instance and the page; the board answers again after 9 s");
  assert.deepEqual(host.restarted, ["instance", "ui"]);
  assert.equal(board.calls.filter(({ path }) => path === "/api/health").length, 1 + Math.ceil(7_000 / HEALTH_EVERY_MS));
});

test("a page that is not running is left as it is, and said", async () => {
  const host = services("stopped");
  const { tool } = restartWith({ "GET /api/queue": queue() }, host);
  assert.equal((await tool.call({ confirm: true })).text, "restarted the instance (the page's service is not running, so it was left as it is); the board answers again after 0 s");
  assert.deepEqual(host.restarted, ["instance"]);
});

test("a board that does not answer within the wait is a refusal that says where to look", async () => {
  const { tool } = restartWith({ "GET /api/queue": queue() }, services(), HEALTH_WAIT_MS + 60_000);
  const { text, isError } = await tool.call({ confirm: true });
  assert.equal(isError, true);
  assert.equal(text, `restarted the instance and the page, but the board has not answered for ${HEALTH_WAIT_MS / 1000} s: board_log(kind: "error") says why`);
});

test("an instance that does not restart says so and restarts nothing else; a page that does not is said, and the board is still waited for", async () => {
  const noInstance = services("running", "instance");
  const first = await restartWith({ "GET /api/queue": queue() }, noInstance).tool.call({ confirm: true });
  assert.deepEqual(first, { text: "the instance did not restart: systemctl --user restart agent-org-instance failed. Nothing else was restarted.", isError: true });
  assert.deepEqual(noInstance.restarted, []);
  const noPage = services("running", "ui");
  const second = await restartWith({ "GET /api/queue": queue() }, noPage).tool.call({ confirm: true });
  assert.equal(second.text, "restarted the instance, but not the page (systemctl --user restart agent-org-ui failed); the board answers again after 0 s");
});
