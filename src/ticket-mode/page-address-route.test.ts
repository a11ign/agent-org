// no-token: none -- the exposure is the in-memory fake (`plugins/fakes/exposure.ts`), never the real tailscale plugin; nothing is spawned and no network is reached
// A11-480: `GET /api/page-address` answers the address of the board's page: the exposure's tailnet address for the page's port, the loopback address when it serves nothing, and none, with why, when it cannot name the machine
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Exposure } from "../plugins/contracts/exposure.ts";
import { createFakeExposure } from "../plugins/fakes/exposure.ts";
import { mcpRoutes } from "./mcp-routes.ts";
import { type PageAddress, pageAddressOf, pageAddressRoute, UNNAMED_PAGE } from "./page-address-route.ts";

const NAME = "agents.tail1234.ts.net";
const UI_PORT = 4748;

/** The route's answer over `exposure`, as `mcpRoutes` serves it. */
const answerOver = (exposure: Exposure | undefined) =>
  mcpRoutes({ source: {} as never, now: () => 0, codeHost: {} as never, repositories: async () => [], pageAddress: () => pageAddressOf(exposure, UI_PORT) }, "GET", "/api/page-address", {});

test("an exposure that serves under a name gives the page's tailnet address for the page's port", async () => {
  assert.deepEqual(await answerOver(createFakeExposure(NAME)), [200, { page: `https://${NAME}:9443/`, reach: "tailnet" } satisfies PageAddress]);
  assert.deepEqual(await pageAddressOf(createFakeExposure(NAME, { ui: 8443, terminal: 9444 }), UI_PORT), { page: `https://${NAME}:8443/`, reach: "tailnet" }, "the page's port is the exposure's");
});

test("a page served on 443 is named by the bare name: the last of the exposure's origins", async () => {
  // As the tailscale plugin answers for 443 (`tailnetHosts`): the name with the port, then the bare name a browser sends.
  const on443 = Object.assign(createFakeExposure(NAME, { ui: 443, terminal: 9444 }), { origins: ({ name, port }: { name: string; port: number }) => [`https://${name}:${port}`, `https://${name}`] });
  assert.deepEqual(await pageAddressOf(on443, UI_PORT), { page: `https://${NAME}/`, reach: "tailnet" });
});

test("an exposure that serves nothing, or none at all, gives the page's loopback address, and is never asked for a name", async () => {
  const loopbackOnly = createFakeExposure(null);
  assert.deepEqual(await answerOver(loopbackOnly), [200, { page: `http://127.0.0.1:${UI_PORT}/`, reach: "loopback" }]);
  assert.deepEqual(loopbackOnly.calls, []);
  assert.deepEqual(await pageAddressOf(undefined, UI_PORT), { page: `http://127.0.0.1:${UI_PORT}/`, reach: "loopback" });
});

test("an exposure that serves but cannot name the machine gives no address, and says to run the doctor", async () => {
  const nameless = Object.assign(createFakeExposure(NAME), { machineName: async () => null });
  assert.deepEqual(await answerOver(nameless), [200, { page: null, reach: "tailnet", why: UNNAMED_PAGE }]);
  assert.match(UNNAMED_PAGE, /cannot name this machine.*agent-org doctor/);
});

test("a board that makes no address leaves the path to the board's 404, and the route names no other request", async () => {
  assert.equal(await pageAddressRoute({}, "GET", "/api/page-address"), undefined);
  const deps = { pageAddress: async (): Promise<PageAddress> => ({ page: "x", reach: "loopback" }) };
  assert.equal(await pageAddressRoute(deps, "POST", "/api/page-address"), undefined);
  assert.equal(await pageAddressRoute(deps, "GET", "/api/page-addresses"), undefined);
});
