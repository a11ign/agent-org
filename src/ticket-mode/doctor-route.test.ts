// no-token: none -- the doctor is a stand-in; no child is started
// A11-504: GET /api/doctor answers the host doctor's lines, a 503 with why when its child gave none, and one doctor for calls that overlap
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DoctorLine } from "./after-merge/observe.ts";
import { type DoctorRead, doctorRoute, sharedDoctor } from "./doctor-route.ts";
import { mcpRoutes } from "./mcp-routes.ts";

const LINES: readonly DoctorLine[] = [{ name: "instance", ok: true, detail: "running", fix: null }, { name: "update lag", ok: false, detail: "behind", warning: true, fix: null }];

test("GET /api/doctor answers the lines, and a child that gave none is a 503 with its reason", async () => {
  assert.deepEqual(await doctorRoute(async () => ({ lines: LINES }), "GET", "/api/doctor"), [200, { lines: LINES }]);
  assert.deepEqual(await doctorRoute(async () => ({ failure: "spawn node ETIMEDOUT" }), "GET", "/api/doctor"), [503, { error: "the doctor did not run: spawn node ETIMEDOUT" }]);
  assert.equal(await doctorRoute(async () => ({ lines: LINES }), "POST", "/api/doctor"), undefined);
});

test("calls that overlap a running doctor wait for it, and a later call runs it again", async () => {
  let runs = 0;
  let finish: (read: DoctorRead) => void = () => {};
  const doctor = sharedDoctor(() => { runs += 1; return new Promise((done) => { finish = done; }); });
  const both = Promise.all([doctor(), doctor()]);
  finish({ lines: LINES });
  assert.deepEqual(await both, [{ lines: LINES }, { lines: LINES }]);
  assert.equal(runs, 1);
  const third = doctor();
  finish({ lines: [] });
  assert.deepEqual(await third, { lines: [] });
  assert.equal(runs, 2);
});

test("the board serves the doctor among the MCP routes, through the doctor it is given", async () => {
  const deps = { source: {} as never, now: () => 0, codeHost: {} as never, repositories: async () => [], doctor: async () => ({ lines: LINES }) };
  assert.deepEqual(await mcpRoutes(deps, "GET", "/api/doctor", {}), [200, { lines: LINES }]);
  assert.equal(await mcpRoutes(deps, "GET", "/api/settings/keys", {}), undefined, "a board given no settings deps serves no setting route");
});
