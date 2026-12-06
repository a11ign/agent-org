// no-token: none -- the plugin is handed fake deps: no Keychain, program, file or network is touched
//
// THE PLUGIN AS CORE USES IT (A11-159): its manifest is read by the registry without importing it, its `create` builds the source from the key the block names, and its doctor checks
// are the rows doctor had before the code moved.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../../src/lib/tmp-fixture.ts";
import { fakePluginDeps } from "../../src/plugins/fakes/deps.ts";
import { fakePluginRepairs } from "../../src/plugins/fakes/repairs.ts";
import type { Runnable } from "../../src/install/doctor-repair.ts";
import { loadEnabled } from "../../src/plugins/loader.ts";
import { defaultCatalog, pluginNamed } from "../../src/plugins/registry.ts";
import { resolveProviders } from "../../src/ticket-mode/providers.ts";
import { create, doctorChecks, onboardSteps } from "./index.ts";

const KEY = "lin_api_SECRETSECRETSECRET";
const MCP = "Checking MCP server health…\n\nlinear: https://mcp.linear.app/mcp (HTTP) - ✔ Connected\n";

/** Fake deps whose `security` prints the key (or fails) and whose `claude mcp list` prints `mcp` (or cannot run). */
const depsWith = ({ key = KEY as string | null, mcp = MCP as string | null, files = {} as Record<string, string>, modes = {} as Record<string, number> } = {}) => fakePluginDeps({
  exec: (file, args) => {
    if (file === "security") return key === null ? { status: 44, stdout: "", stderr: "could not be found" } : { status: 0, stdout: `${key}\n`, stderr: "" };
    if (file === "claude" && args.join(" ") === "mcp list") return mcp === null ? { status: null, stdout: "", stderr: "not found" } : { status: 0, stdout: mcp, stderr: "" };
    return { status: null, stdout: "", stderr: "cannot start" };
  },
  readFile: (path) => files[path] ?? (() => { throw new Error("ENOENT"); })(),
  mode: (path) => modes[path] ?? null,
});

test("the registry finds the plugin as the bundled tracker linear, from its manifest alone, and the manifest brings its settings, tooling and writer", () => {
  const plugin = pluginNamed(defaultCatalog(), "linear");
  assert.ok(plugin !== undefined);
  assert.deepEqual([plugin.concern, plugin.where, plugin.contract, plugin.entry], ["tracker", "bundled", "1.12", "index.ts"]);
  assert.deepEqual(Object.keys(plugin.settings), ["key", "key.path", "key.keychain", "connectors", "workingState", "plannedState", "ticketLabel", "takenStates"],
    "the entries the Settings page drew for the tracker, in the order it drew them");
  for (const [name, entry] of Object.entries(plugin.settings)) assert.equal(entry.key, `tickets.providers.tracker.${name}`);
  assert.deepEqual(plugin.tooling.connectors, ["^mcp__linear__(get|list|search|extract)_", "^mcp__linear__save_comment$"], "the read-only connectors, and a comment on a ticket: never a save of an issue");
  assert.deepEqual(plugin.tooling.mcpServers, ["linear"]);
  assert.deepEqual(plugin.tooling.writer?.createTool, "mcp__linear__save_issue");
  assert.deepEqual(plugin.tooling.writer?.attachTools, ["mcp__linear__prepare_attachment_upload", "mcp__linear__create_attachment_from_upload"]);
  assert.deepEqual(plugin.tooling.writer?.priorities, { urgent: 1, high: 2, medium: 3, low: 4, none: 0 });
  for (const connector of plugin.tooling.connectors) assert.equal(connector.startsWith("^mcp__linear__"), true);
  for (const pattern of plugin.tooling.connectors) assert.equal(new RegExp(pattern).test(plugin.tooling.writer!.createTool), false, `${pattern} lets a worker call the create tool`);
});

test("the plugin has no dependencies and its entry exports what the loader needs", () => {
  assert.equal(typeof create, "function");
  assert.equal(typeof doctorChecks, "function");
  assert.deepEqual(onboardSteps.map(({ name }) => name), ["key location", "key storage", "mcp registration", "read connectors"]);
  for (const step of onboardSteps) assert.ok(step.explain.length > 0, step.name);
});

test("the loader loads the plugin for the default host, builds its source from the Keychain, and never prints the key", async () => {
  const providers = resolveProviders({ tickets: {} });
  const log: string[] = [];
  const result = await loadEnabled(providers, defaultCatalog(), { ...depsWith(), log: (line) => log.push(line) });
  assert.deepEqual(result.refusals, []);
  assert.deepEqual(result.loaded.map(({ plugin }) => plugin.name), ["linear", "github", "local"], "the default host enables the bundled code host beside the tracker (A11-160), and the bundled exposure (A11-162)");
  assert.equal(typeof (result.loaded[0].implementation as { assigned: unknown }).assigned, "function");
  assert.equal(log.join("\n").includes(KEY), false);
});

test("create reads the key where the block says, sends it only to Linear, and refuses a key it cannot read or a shape it does not know, naming the Keychain command", async () => {
  const sent: { url: string; authorization: string }[] = [];
  const fetch = (async (url: string, init: RequestInit = {}) => {
    sent.push({ url, authorization: (init.headers as Record<string, string>).Authorization });
    return new Response(JSON.stringify({ data: { viewer: { id: "u-1", name: "Dan Beck", email: null } } }), { status: 200 });
  }) as typeof globalThis.fetch;
  const source = create({}, { ...depsWith(), fetch });
  assert.equal(await source.viewer!(), "Dan Beck");
  assert.deepEqual(sent, [{ url: "https://api.linear.app/graphql", authorization: KEY }]);
  const onFile = create({ key: { path: "/k/linear.key" } }, { ...depsWith({ files: { "/k/linear.key": `${KEY}\n` } }), fetch });
  assert.equal(await onFile.viewer!(), "Dan Beck");
  assert.throws(() => create({}, depsWith({ key: null })), /no Linear key in the Keychain under agent-org-linear\. Store one with: security add-generic-password -a "\$USER" -s agent-org-linear -w/);
  assert.throws(() => create({ key: { path: "relative" } }, depsWith()), /tickets\.providers\.tracker\.key\.path must be an absolute path/);
  assert.throws(() => create({ key: "file" }, depsWith()), /tickets\.providers\.tracker\.key must be \{ "keychain"/);
});

test("A11-359: create sends every call through the deps' fresh-connection fetch when it has one, and through `fetch` when it has not", async () => {
  const seen: string[] = [];
  const answer = (name: string) => (async () => { seen.push(name); return new Response(JSON.stringify({ data: { viewer: { id: "u-1", name: "Dan Beck", email: null } } }), { status: 200 }); }) as typeof globalThis.fetch;
  await create({}, { ...depsWith(), fetch: answer("pooled"), freshFetch: answer("fresh") }).viewer!();
  await create({}, { ...depsWith(), fetch: answer("pooled") }).viewer!();
  assert.deepEqual(seen, ["fresh", "pooled"]);
});

test("A11-359: only the board's process keeps the count of calls in the state folder: a short-lived one leaves the board's alone", async () => {
  const dir = tmpDir("linear-record-");
  const answer = (async () => new Response(JSON.stringify({ data: { viewer: { id: "u-1", name: "Dan Beck", email: null } } }), { status: 200 })) as typeof globalThis.fetch;
  const callWith = async (extra: { recordCalls?: true }) => { await create({}, { ...depsWith(), stateDir: dir, fetch: answer, ...extra }).viewer!(); };
  await callWith({});
  assert.equal(existsSync(join(dir, "linear-calls.json")), false, "a process that is not the board writes no count");
  await callWith({ recordCalls: true });
  assert.equal(existsSync(join(dir, "linear-calls.json")), true, "the board does");
});

test("the plugin's rows are the ones doctor had: the key is readable, and Linear's MCP is connected, each with its own fix", async () => {
  const rows = async (deps: ReturnType<typeof depsWith>, settings = {}) => Object.fromEntries((await doctorChecks(settings, deps)).map((row) => [row.name, row]));
  const working = await rows(depsWith());
  assert.deepEqual(Object.keys(working), ["tracker key", "linear mcp", "linear calls", "ticket label"]);
  assert.deepEqual([working["tracker key"].ok, working["tracker key"].detail], [true, "readable from Keychain service agent-org-linear"]);
  assert.deepEqual([working["linear mcp"].ok, working["linear mcp"].detail], [true, "linear: https://mcp.linear.app/mcp (HTTP) - ✔ Connected"]);
  assert.equal(JSON.stringify(working).includes(KEY), false, "the key is never in a row");
  const noKey = await rows(depsWith({ key: null }));
  assert.equal(noKey["tracker key"].fix, "security add-generic-password -a \"$USER\" -s agent-org-linear -w");
  const noFile = await rows(depsWith({}), { key: { path: "/k/linear.key" } });
  assert.equal(noFile["tracker key"].fix, "write your Linear personal API key to /k/linear.key with mode 600, or run `agent-org onboard`");
  const open = await rows(depsWith({ files: { "/k/linear.key": KEY }, modes: { "/k/linear.key": 0o644 } }), { key: { path: "/k/linear.key" } });
  assert.deepEqual([open["tracker key"].ok, open["tracker key"].detail, open["tracker key"].fix], [false, "/k/linear.key can be read by other users (mode 644)", "chmod 600 /k/linear.key"]);
  const private600 = await rows(depsWith({ files: { "/k/linear.key": KEY }, modes: { "/k/linear.key": 0o600 } }), { key: { path: "/k/linear.key" } });
  assert.equal(private600["tracker key"].ok, true);
  assert.equal((await rows(depsWith(), { key: { path: "relative" } }))["tracker key"].ok, false, "a key of the wrong shape fails its row, with the refusal's words");
  assert.match((await rows(depsWith(), { key: { path: "relative" } }))["tracker key"].detail, /must be an absolute path/);
});

test("Linear's MCP row says whether Claude Code has it, whether it connects, and whether `claude` can run", async () => {
  const mcp = async (output: string | null) => (await doctorChecks({}, depsWith({ mcp: output })))[1];
  const absent = await mcp("bookctx: http://x - ✔ Connected\n");
  assert.deepEqual([absent.ok, absent.detail], [false, "Claude Code has no `linear` MCP, so workers cannot read their tickets"]);
  assert.match(absent.fix ?? "", /agent-org onboard/);
  const failing = await mcp("linear: https://mcp.linear.app/mcp (HTTP) - ✘ Failed to connect\n");
  assert.equal(failing.ok, false);
  assert.match(failing.fix ?? "", /claude mcp remove linear --scope user/);
  const none = await mcp(null);
  assert.deepEqual([none.ok, none.detail], [false, "`claude mcp list` could not run"]);
});

/** A Linear that answers the team the `ticket label` row asks for (FAKE, unless `teams` says) and the labels it can give a ticket, and records the variables of each call. */
function labelLinear({ labels = ["Ticket mode", "Bug"] as string[], teams = [{ id: "t1", key: "FAKE" }], groups = [] as string[], workspace = [] as string[] } = {}) {
  const asked: { query: string; variables: Record<string, unknown>; key: string | null }[] = [];
  const fetch: typeof globalThis.fetch = async (_url, init) => {
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
    asked.push({ query, variables, key: new Headers(init?.headers).get("authorization") });
    const data = query.includes("issueLabels")
      ? { issueLabels: { nodes: [...labels.map((name) => ({ name, isGroup: false })), ...groups.map((name) => ({ name, isGroup: true })), ...workspace.map((name) => ({ name, isGroup: false }))] } }
      : { teams: { nodes: teams } };
    return new Response(JSON.stringify({ data }), { status: 200 });
  };
  return { asked, fetch };
}

const labelRow = async (settings: Record<string, unknown>, over: Parameters<typeof fakePluginDeps>[0] = {}) =>
  (await doctorChecks(settings, { ...depsWith(), ...over })).find(({ name }) => name === "ticket label")!;

test("A11-500: the ticket label row fails when ticketLabel is unset or names a label the team lacks, naming the team's labels, and passes when the team has it", async () => {
  const linear = labelLinear({ groups: ["Area"], workspace: ["Bug"] });
  const unset = await labelRow({}, { fetch: linear.fetch });
  assert.deepEqual([unset.ok, unset.detail], [false, "tickets.providers.tracker.ticketLabel is not set, so `file_ticket` refuses every ticket: team FAKE's labels are Ticket mode, Bug"],
    "each name once, and no group, which no ticket is given");
  assert.equal(unset.fix, "set tickets.providers.tracker.ticketLabel to the label tickets are filed with");
  assert.equal(linear.asked[0].key, KEY, "Linear is asked with the block's key, which no row prints");
  assert.equal(JSON.stringify(unset).includes(KEY), false);
  const lacking = await labelRow({ ticketLabel: "Agent" }, { fetch: labelLinear().fetch });
  assert.deepEqual([lacking.ok, lacking.detail], [false, "tickets.providers.tracker.ticketLabel is Agent, which team FAKE lacks, so `file_ticket` refuses every ticket: team FAKE's labels are Ticket mode, Bug"]);
  assert.equal(lacking.repair, undefined, "a label that is set is a person's choice: nothing rewrites it");
  const held = await labelRow({ ticketLabel: "Ticket mode" }, { fetch: labelLinear().fetch });
  assert.deepEqual([held.ok, held.detail, held.repair], [true, "Ticket mode, which team FAKE has", undefined]);
  const picked = labelLinear({ teams: [{ id: "t9", key: "OPS" }] });
  assert.equal((await labelRow({ ticketLabel: "Ticket mode" }, { fetch: picked.fetch, pick: { team: "OPS" } })).detail, "Ticket mode, which team OPS has");
  assert.deepEqual(picked.asked.map(({ variables }) => variables), [{ key: "OPS" }, { id: "t9" }], "the team tickets.pick names, and that team's labels");
});

test("A11-500: an unset ticket label is repaired as Ticket mode only when the team has a label of that name, through the host-file writer", async () => {
  const host = { tickets: { providers: { tracker: { provider: "linear" } } } };
  const repairs = fakePluginRepairs(host);
  const unset = await labelRow({}, { fetch: labelLinear().fetch, repairs });
  const repair = unset.repair as Runnable;
  assert.equal(repair.says, "write tickets.providers.tracker.ticketLabel as Ticket mode");
  assert.deepEqual(await repair.run(), { ok: true, line: "wrote tickets.providers.tracker.ticketLabel as Ticket mode, and the old host file is kept at /host.json.before-repair-test" });
  assert.deepEqual(repairs.record.edits, [[{ path: ["tickets", "providers", "tracker", "ticketLabel"], value: "Ticket mode" }]]);
  assert.equal((await labelRow({}, { fetch: labelLinear().fetch })).repair, undefined, "deps that give no repairs build none");
  const other = await labelRow({}, { fetch: labelLinear({ labels: ["Bug", "ticket mode"] }).fetch, repairs });
  assert.deepEqual([other.ok, other.repair], [false, undefined], "no label named exactly Ticket mode: which label tickets are filed with is a choice no command knows");
  assert.match(other.detail, /team FAKE's labels are Bug, ticket mode$/);
  // The plan's rule: exactly one candidate. The team's label and the workspace's of the same name are two, and so are two that differ only in case.
  for (const [labels, workspace] of [[["Ticket mode"], ["Ticket mode"]], [["Ticket mode", "ticket mode"], []], [["Ticket mode", " Ticket Mode "], []]]) {
    const two = await labelRow({}, { fetch: labelLinear({ labels, workspace }).fetch, repairs });
    assert.deepEqual([two.ok, two.repair], [false, undefined], `${JSON.stringify([...labels, ...workspace])} leave a choice of label`);
  }
  assert.match((await labelRow({}, { fetch: labelLinear({ labels: ["Ticket mode"], workspace: ["Ticket mode"] }).fetch })).detail, /team FAKE's labels are Ticket mode$/, "the row names each label once");
  const since = fakePluginRepairs({ tickets: { providers: { tracker: { provider: "linear", ticketLabel: "Agent" } } } });
  const late = (await labelRow({}, { fetch: labelLinear().fetch, repairs: since })).repair as Runnable;
  assert.deepEqual([await late.run(), since.record.edits], [{ ok: true, line: "tickets.providers.tracker.ticketLabel is set already, so nothing was written" }, []], "a label set since the row was read is left");
  const blockless = (await labelRow({}, { fetch: labelLinear().fetch, repairs: fakePluginRepairs({ tickets: {} }) })).repair as Runnable;
  assert.deepEqual(await blockless.run(), { ok: false, line: "the host file has no tracker block that names its provider to put the label in: run `agent-org onboard`, which writes it" });
});

test("A11-500: labels that cannot be read leave the ticket label row failed and unrepaired, saying why", async () => {
  const refused: typeof globalThis.fetch = () => Promise.reject(new Error("fetch failed"));
  const repairs = fakePluginRepairs({ tickets: { providers: { tracker: { provider: "linear" } } } });
  const unset = await labelRow({}, { fetch: refused, repairs });
  assert.deepEqual([unset.ok, unset.detail, unset.repair], [false, "tickets.providers.tracker.ticketLabel is not set, so `file_ticket` refuses every ticket, and the team's labels could not be read: fetch failed", undefined]);
  const set = await labelRow({ ticketLabel: "Ticket mode" }, { fetch: refused });
  assert.deepEqual([set.ok, set.detail], [false, "tickets.providers.tracker.ticketLabel is Ticket mode, and whether the team a ticket is filed in has it is unknown: its labels could not be read: fetch failed"]);
  const keyless = await labelRow({ ticketLabel: "Ticket mode" }, { ...depsWith({ key: null }), fetch: labelLinear().fetch });
  assert.equal(keyless.ok, false, "no key, no labels read");
  const many = await labelRow({}, { fetch: labelLinear({ teams: [{ id: "a", key: "A" }, { id: "b", key: "B" }] }).fetch, repairs });
  assert.match(many.detail, /tickets\.pick names no team, and the workspace has more than one team/);
  assert.equal(many.repair, undefined);
});

test("A11-500: a calls count that cannot be read is repaired by moving it aside, so the board writes it afresh", async () => {
  const repairs = fakePluginRepairs();
  const unreadable = await doctorChecks({}, { ...depsWith(), fetch: labelLinear().fetch, stateDir: "/state", readFile: () => { throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" }); }, repairs });
  const calls = unreadable.find(({ name }) => name === "linear calls")!;
  assert.equal(calls.ok, false);
  const repair = calls.repair as Runnable;
  assert.equal(repair.says, "move /state/linear-calls.json aside, so the board writes it afresh");
  assert.deepEqual(await repair.run(), { ok: true, line: "moved /state/linear-calls.json to /state/linear-calls.json.unreadable-test" });
  assert.deepEqual(repairs.record.moved, ["/state/linear-calls.json"]);
  const garbled = await doctorChecks({}, { ...depsWith({ files: { "/state/linear-calls.json": "not json" } }), fetch: labelLinear().fetch, stateDir: "/state", repairs });
  assert.equal((garbled.find(({ name }) => name === "linear calls")!.repair as Runnable).says, "move /state/linear-calls.json aside, so the board writes it afresh");
  const none = await doctorChecks({}, { ...depsWith(), fetch: labelLinear().fetch, stateDir: "/state", repairs });
  assert.equal(none.find(({ name }) => name === "linear calls")!.repair, undefined, "a file that is not there is no call yet, which passes");
});
