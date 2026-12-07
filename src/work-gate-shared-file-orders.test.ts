// no-token: gh -- pure: `sharedFileOrders` and `perPullRequestOrders` over in-memory pull requests; nothing reaches `gh`, `git` or herdr
/**
 * #3480: TWO OPEN PULL REQUESTS THAT CHANGE ONE FILE ARE REPORTED TO THE OWNER OF THE LATER ONE, before either conflicts.
 *
 * THE FIXTURE IS THE INCIDENT, a11ign/agent-org 2026-10-04: #148, #149 and #150 with the file lists `gh pr view --json files` returned at the
 * moment the last of them opened (13:41:48Z), changesets included because B4's exclusion of them is one of the cases. #151 and #152, opened
 * two minutes later, are the pair with nothing in common.
 *
 * POSITIVE CONTROLS: `INCIDENT` yields orders -- the non-empty case that every emptiness below is read against, and each of those differs
 * from it in ONE fact (a file, a changeset, a hold, a wait, a count, a repository). `INCIDENT` yielded none on the code before this row,
 * because nothing compared one pull request with another.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sharedFileOrders } from "./work-gate/shared-file-orders.ts";
import { perPullRequestOrders } from "./work-gate/pr-orders.ts";
import { testEach } from "./lib/test-each.ts";

type Order = { session: string, fallback?: string, cause: string, causeKey: string, prompt: string, subject: string };
type Pr = { number: number, files: { path: string }[], changedFiles: number, labels: { name: string }[], body: string, comments: unknown[], repoKey?: string, repo?: string,
  headRefName: string };

const CHANGESET = (name: string) => `.changeset/${name}.md`;
const BUTTONS_FILES = [CHANGESET("buttons-are-drawn"), "docs/messaging.md", "src/messaging/answers.ts", "src/messaging/answers.test.ts", "src/messaging/converse.ts",
  "src/messaging/converse.test.ts", "src/messaging/core.ts", "src/messaging/core.test.ts", "src/messaging/event.ts", "src/messaging/inbound.ts",
  "src/messaging/inbound.test.ts", "src/messaging/listen.ts", "src/messaging/listen.test.ts", "src/messaging/providers/telegram/poll.test.ts",
  "src/messaging/providers/telegram/send.ts", "src/messaging/providers/telegram/send.test.ts", "src/messaging/watch-buttons.test.ts", "src/messaging/watch.ts"];
const INCIDENT_FILES = [CHANGESET("incident-says-what-is-being-done"), "docs/messaging.md", "src/messaging/sources/incidents.ts", "src/messaging/sources/incidents.test.ts",
  "src/messaging/sources/readers.ts", "src/messaging/sources/readers.test.ts", "src/messaging/sources/stall.ts", "src/messaging/sources/stall.test.ts", "src/messaging/watch.ts"];
const MILESTONE_FILES = [CHANGESET("a-milestone-moving-is-told"), "src/messaging/check.ts", "src/messaging/config.ts", "src/messaging/config.test.ts", "src/messaging/core.ts",
  "src/messaging/event.ts", "src/messaging/sources/milestones.ts", "src/messaging/sources/milestones.test.ts", "src/messaging/watch.ts"];
const TOOL_VERSION_FILES = [CHANGESET("host-runs-one-tool-version"), "src/host-config.ts", "src/host-units.ts", "src/lib/release-tag.ts", "src/lib/tool-version.ts",
  "src/packaging/host-tool-install.test.ts", "src/packaging/host-units.test.ts", "src/packaging/work-tick-crash-exit.test.ts", "src/update-tool.ts", "src/update-tool.test.ts",
  "src/work-tick.ts"];
const DEFERRED_ORDER_FILES = [CHANGESET("deferred-order-is-a-stall"), "src/api-pool.ts", "src/org-health.ts", "src/packaging/deferred-order-is-a-stall.test.ts",
  "src/packaging/graphql-pool-health.test.ts", "src/packaging/ready-flip-on-green-checks.test.ts", "src/packaging/repeating-lines.test.ts",
  "src/packaging/wake-busy-seat-deferral.test.ts", "src/packaging/wake-capacity-deferral.test.ts", "src/wake.ts", "src/work-gate.ts", "src/work-gate/org-health.ts",
  "src/work-gate/pr-orders.ts"];

const prOf = (number: number, paths: string[], over: Partial<Pr> & { session?: string | null } = {}): Pr => {
  const { session = `worker-${number}`, ...rest } = over;
  return { number, files: paths.map((path) => ({ path })), changedFiles: paths.length, headRefName: `agent/some-slug-${number}`,
    labels: session === null ? [] : [{ name: `session:${session}` }], body: "", comments: [], ...rest };
};
const INCIDENT = () => [prOf(148, BUTTONS_FILES, { session: "worker-3423" }), prOf(149, INCIDENT_FILES, { session: "worker-3419" }), prOf(150, MILESTONE_FILES, { session: "worker-3414" })];
const quiet = () => undefined;
const ordersOf = (prs: Pr[], say: (line: string) => void = quiet) => sharedFileOrders(prs, say) as Order[];

test("(1) the 13:41:48Z fixture: the owners of #149 and #150 are told, #148 -- first of the three -- is not", () => {
  const orders = ordersOf(INCIDENT());
  assert.deepEqual(orders.map((o) => o.session), ["worker-3419", "worker-3414"], "one order per LATER pull request, in number order -- and none for #148");
  const [toIncident, toMilestone] = orders;
  assert.match(toIncident.prompt, /#148, which is ahead of it \(opened first\), on `docs\/messaging\.md`, `src\/messaging\/watch\.ts`/);
  assert.doesNotMatch(toIncident.prompt, /core\.ts/, "#149 shares nothing but those two with #148");
  assert.match(toMilestone.prompt, /#148, which is ahead of it \(opened first\), on `src\/messaging\/core\.ts`, `src\/messaging\/event\.ts`, `src\/messaging\/watch\.ts`/);
  assert.match(toMilestone.prompt, /#149, which is ahead of it \(opened first\), on `src\/messaging\/watch\.ts`/);
  assert.doesNotMatch(toMilestone.prompt, /buttons-are-drawn|\.changeset/, "a changeset is never named as a shared file");
  for (const order of orders) {
    assert.equal(order.cause, "pr-merge-conflict", "filed under an existing cause, not a new one");
    assert.match(order.prompt, /Do not rebase onto `main` yet and do not ask for a review; hold behind it/);
    assert.match(order.prompt, /`Waiting-for: merged #148`/);
    assert.match(order.prompt, /rebase once, after it merges/);
  }
  assert.match(toMilestone.prompt, /`Waiting-for: merged #149`/, "one wait per pull request ahead, so both are named");
});

test("(1) it reaches the tick: `perPullRequestOrders` carries the same orders, where `decide` reads them", () => {
  const shared = (perPullRequestOrders(INCIDENT(), null, null, Date.now()) as Order[]).filter((o) => o.causeKey.includes("/shares/"));
  assert.deepEqual(shared.map((o) => o.session), ["worker-3419", "worker-3414"]);
});

test("(2) NEGATIVE CONTROL: #151 and #152, no common file, produce nothing -- the same call that yields orders for the fixture above", () => {
  assert.equal(ordersOf(INCIDENT()).length, 2, "the control's own positive: the same call is not silent");
  assert.deepEqual(ordersOf([prOf(151, TOOL_VERSION_FILES), prOf(152, DEFERRED_ORDER_FILES)]), []);
});

test("(3) a shared `.changeset/*.md` NAME is no overlap -- B4's exclusion, on both sides", () => {
  const same = CHANGESET("release-note");
  assert.deepEqual(ordersOf([prOf(151, [...TOOL_VERSION_FILES, same]), prOf(152, [...DEFERRED_ORDER_FILES, same])]), []);
  // the control: the same pair with ONE real file in common is reported, so the empty result above is the changeset's doing and nothing else
  assert.equal(ordersOf([prOf(151, [...TOOL_VERSION_FILES, same, "src/shared.mjs"]), prOf(152, [...DEFERRED_ORDER_FILES, same, "src/shared.mjs"])]).length, 1);
});

const sequenced = (over: Partial<Pr>) => [prOf(148, BUTTONS_FILES), prOf(149, INCIDENT_FILES, { session: "worker-3419", ...over })];
const HOLD = { name: "hold:worker-3419" };
const WAIT = "Waiting-for: merged #148";

test("(4) the later pull request held AND waiting for the one ahead is sequenced, and is not reported", () => {
  assert.deepEqual(ordersOf(sequenced({ labels: [{ name: "session:worker-3419" }, HOLD], body: `Held.\n\n${WAIT}\n` })), []);
});

test("(4) the label ALONE, the wait ALONE, or a wait for some OTHER pull request each leave it reported", () => {
  assert.equal(ordersOf(sequenced({ labels: [{ name: "session:worker-3419" }, HOLD] })).length, 1, "a hold nobody can lift is not a sequence");
  assert.equal(ordersOf(sequenced({ body: WAIT })).length, 1, "a wait that holds nothing is not a sequence");
  assert.equal(ordersOf(sequenced({ labels: [{ name: "session:worker-3419" }, HOLD], body: "Waiting-for: merged #999" })).length, 1, "a wait for another pull request");
  assert.equal(ordersOf(sequenced({ labels: [{ name: "session:worker-3419" }, HOLD], body: "Waiting-for: closed #148" })).length, 1, "`closed` is not the row's `merged`");
});

test("(4) the wait may be said in the hold's marker comment, which is where `pr:hold` writes it", () => {
  const comment = { body: `<!-- pr-hold-until -->\n${WAIT}`, createdAt: "2026-10-04T14:00:00Z" };
  assert.deepEqual(ordersOf(sequenced({ labels: [{ name: "session:worker-3419" }, HOLD], comments: [comment] })), []);
});

test("(4) a pull request waiting on only SOME of those ahead is still told about the rest", () => {
  const prs = INCIDENT();
  prs[2] = { ...prs[2], labels: [...prs[2].labels, HOLD], body: "Waiting-for: merged #148" };
  const [order, ...rest] = ordersOf(prs).filter((o) => o.session === "worker-3414");
  assert.equal(rest.length, 0);
  assert.doesNotMatch(order.prompt, /#148, which is ahead/);
  assert.match(order.prompt, /#149, which is ahead of it \(opened first\), on `src\/messaging\/watch\.ts`/);
});

test("(5) the same fixture next tick is the same `causeKey`; a file the later pull request adds changes it", () => {
  const first = ordersOf(INCIDENT()).map((o) => o.causeKey);
  assert.deepEqual(ordersOf(INCIDENT()).map((o) => o.causeKey), first, "sent once");
  assert.equal(new Set(first).size, first.length);
  const grown = INCIDENT();
  grown[1] = prOf(149, [...INCIDENT_FILES, "src/messaging/core.ts"], { session: "worker-3419" });
  const [incidentKey, milestoneKey] = ordersOf(grown).map((o) => o.causeKey);
  assert.notEqual(incidentKey, first[0], "#149 now also shares core.ts with #148");
  assert.notEqual(milestoneKey, first[1], "and #150 now shares core.ts with #149 as well");
  const [other] = ordersOf([prOf(148, BUTTONS_FILES), prOf(149, [...INCIDENT_FILES, "src/messaging/not-shared.mjs"], { session: "worker-3419" })]);
  assert.equal(other.causeKey, first[0], "a file the later one adds that nobody shares does not move the key");
});

test("(6) a list shorter than its `changedFiles` is left OUT, with a diagnostic, and never reads as 'no overlap'", () => {
  const short = prOf(149, INCIDENT_FILES, { session: "worker-3419", changedFiles: INCIDENT_FILES.length + 1 });
  const said: string[] = [];
  assert.deepEqual(ordersOf([prOf(148, BUTTONS_FILES), short], (line) => said.push(line)), []);
  assert.equal(said.length, 1);
  assert.match(said[0], /#149 lists 9 files, not the 10 it reports -- left out of the shared-file comparison, which is NOT a reading of "no overlap"/);
  // the control: the same pair with the count it really has is compared, and reported
  const whole: string[] = [];
  assert.equal(ordersOf([prOf(148, BUTTONS_FILES), prOf(149, INCIDENT_FILES, { session: "worker-3419" })], (line) => whole.push(line)).length, 1);
  assert.deepEqual(whole, [], "a whole list says nothing");
});

test("(6) a pull request left out does not take the others with it", () => {
  const prs = [...INCIDENT().slice(0, 2), { ...prOf(150, MILESTONE_FILES), changedFiles: 99 }];
  assert.deepEqual(ordersOf(prs).map((o) => o.session), ["worker-3419"], "#148 and #149 are still compared");
});

test("(7) pull requests of DIFFERENT repositories never overlap on a path name", () => {
  const here = prOf(148, BUTTONS_FILES, { session: "worker-3423" });
  const there = prOf(149, INCIDENT_FILES, { session: "worker-3419", repoKey: "agent-org", repo: "a11ign/agent-org" });
  assert.deepEqual(ordersOf([here, there]), []);
  // the control: the same two in ONE repository overlap
  assert.equal(ordersOf([{ ...here, repoKey: "agent-org", repo: "a11ign/agent-org" }, there]).length, 1);
});

test("(7) a keyed repository's order names its pull requests by key, and a wait is read against ITS repository", () => {
  const keyed = (n: number, paths: string[], over: Parameters<typeof prOf>[2] = {}) => prOf(n, paths, { repoKey: "agent-org", repo: "a11ign/agent-org", ...over });
  const [order] = ordersOf([keyed(148, BUTTONS_FILES), keyed(149, INCIDENT_FILES, { session: "worker-3419" })]);
  assert.equal(order.subject, "pr-agent-org#149");
  assert.match(order.prompt, /agent-org#149 changes files that another open pull request also changes:/);
  assert.match(order.prompt, /--repo-key=agent-org/);
  const held = { labels: [{ name: "session:worker-3419" }, HOLD], body: WAIT };
  assert.deepEqual(ordersOf([keyed(148, BUTTONS_FILES), keyed(149, INCIDENT_FILES, held)]), [], "a bare #148 on an agent-org pull request is agent-org's #148");
  assert.equal(ordersOf([keyed(148, BUTTONS_FILES), keyed(149, INCIDENT_FILES, { ...held, body: "Waiting-for: merged a11ign/a11ign#148" })]).length, 1, "another repository's #148 is no sequence");
});

type NoSessionOrders = { order: Order; owned: Order };

const NO_SESSION_CHECKS: { name: string; check: (orders: NoSessionOrders) => void }[] = [
  { name: "routes to product-manager", check: ({ order }) => assert.equal(order.session, "product-manager") },
  { name: "says it has no owner", check: ({ order }) => assert.match(order.prompt, /IT HAS NO OWNER/) },
  {
    name: "keys its cause to product-manager",
    check: ({ order }) => assert.match(order.causeKey, /^product-manager\/pr-merge-conflict\/pr-149\/shares\//),
  },
  {
    name: "has no second hop",
    check: ({ order }) => assert.equal(order.fallback, undefined, "product-manager is already the fallback, so no second hop"),
  },
  {
    name: "takes the hold for whoever is given the pull request",
    check: ({ order }) => assert.match(order.prompt, /--session=<its-owner>/, "the hold is taken by whoever is given the pull request, not by the reader of this order"),
  },
  { name: "CONTROL: a labelled pull request goes to its session", check: ({ owned }) => assert.equal(owned.session, "worker-3419") },
  { name: "CONTROL: and does not say it has no owner", check: ({ owned }) => assert.doesNotMatch(owned.prompt, /NO OWNER/) },
  {
    name: "CONTROL: an owner whose session is gone is routed on",
    check: ({ owned }) => assert.equal(owned.fallback, "product-manager", "an owner whose session is gone is routed on, as the checkless order's is"),
  },
];

testEach("(8) a pull request with no `session:` label routes to product-manager, and the text says it has no owner", NO_SESSION_CHECKS, (testCase) => {
  const [order] = ordersOf([prOf(148, BUTTONS_FILES), prOf(149, INCIDENT_FILES, { session: null })]);
  // the control: with a label it goes to that session and does not say so
  const [owned] = ordersOf([prOf(148, BUTTONS_FILES), prOf(149, INCIDENT_FILES, { session: "worker-3419" })]);
  testCase.check({ order, owned });
});

test("a pull request with no files read at all, or none handed in, is not an accusation and says nothing", () => {
  const said: string[] = [];
  const unread = { number: 150, labels: [], body: "", comments: [] };
  assert.deepEqual(sharedFileOrders([prOf(148, BUTTONS_FILES), unread, null as unknown as Pr], (line) => said.push(line)), []);
  assert.deepEqual(sharedFileOrders(null as unknown as Pr[], quiet), []);
  assert.deepEqual(said, []);
});

type OverlapOrders = { order: Order; rest: Order[] };

const BOT_OVERLAP_CHECKS: { name: string; check: (orders: OverlapOrders) => void }[] = [
  { name: "POSITIVE CONTROL: the overlap is ordered at all", check: ({ rest }) => assert.equal(rest.length, 0, "POSITIVE CONTROL: the overlap is ordered at all") },
  { name: "goes to ceo", check: ({ order }) => assert.equal(order.session, "ceo") },
  {
    name: "gives the bot's reason",
    check: ({ order }) => assert.match(order.prompt, /A dependency bot opened it and no session works such a pull request/),
  },
  {
    name: "does not name the session label or the row",
    check: ({ order }) => assert.doesNotMatch(order.prompt, /its session label, or the row it closes, names you/),
  },
  { name: "does not say it has no owner", check: ({ order }) => assert.doesNotMatch(order.prompt, /IT HAS NO OWNER/) },
];

testEach("(#4624) a dependency bot's pull request overlapping an earlier one goes to ceo with the bot's reason, not 'its label or row names you'", BOT_OVERLAP_CHECKS, (testCase) => {
  const bot = prOf(149, INCIDENT_FILES, { session: null, headRefName: "dependabot/npm_and_yarn/axe-core-4.14.0", author: { login: "app/dependabot" } } as Partial<Pr>);
  const [order, ...rest] = ordersOf([prOf(148, BUTTONS_FILES), bot]);
  testCase.check({ order, rest });
});

const ENDED_OWNER_CHECKS: { name: string; check: (orders: OverlapOrders) => void }[] = [
  { name: "POSITIVE CONTROL: the overlap is ordered at all", check: ({ rest }) => assert.equal(rest.length, 0, "POSITIVE CONTROL: the overlap is ordered at all") },
  { name: "goes to product-manager", check: ({ order }) => assert.equal(order.session, "product-manager") },
  {
    name: "names the ended owner and the closed row",
    check: ({ order }) => assert.match(order.prompt, /label names `worker-4624`, which has ENDED, and the row it closed is closed/),
  },
  {
    name: "does not name the session label or the row",
    check: ({ order }) => assert.doesNotMatch(order.prompt, /its session label, or the row it closes, names you/),
  },
  { name: "does not say it has no owner", check: ({ order }) => assert.doesNotMatch(order.prompt, /IT HAS NO OWNER/) },
];

testEach("(#4644) a dead owner's pull request whose row is closed overlapping an earlier one goes to product-manager with the ended owner named", ENDED_OWNER_CHECKS, (testCase) => {
  const gone = prOf(149, INCIDENT_FILES, { session: "worker-4624", labelEnded: true, closingRowsClosed: true } as Partial<Pr>);
  const [order, ...rest] = ordersOf([prOf(148, BUTTONS_FILES), gone]);
  testCase.check({ order, rest });
});
