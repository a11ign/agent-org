import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { sessionClaim, type ClaimDeps } from "./session-claim.ts";
import { INTERACTIVE_SESSION } from "./worktree-owner.ts";
import { withEndedLabels } from "./work-gate/pr-owners.ts";
import { labelAfterCreate, unstampableRefusal } from "./pr-open.ts";
import { forgetActivation, substituteCodeHost } from "./plugins/active.ts";
import { createFakeCodeHost } from "./plugins/fakes/code-host.ts";

beforeEach(() => substituteCodeHost(createFakeCodeHost()));
afterEach(() => forgetActivation());

const CODE = [{ key: "agent-org", repo: "a11ign/agent-org" }];
const claim = (over: Partial<ClaimDeps> = {}) => {
  const stamped: [string, string][] = [];
  const result = sessionClaim({ env: {}, tree: "/t", git: () => "https://github.com/a11ign/agent-org.git", code: CODE, owner: () => null,
    stamp: (tree, session) => { stamped.push([tree, session]); }, ...over });
  return { result, stamped };
};

test("A11-464: the person's interactive session claims a checkout of a declared repository through the stamp writer", () => {
  const { result, stamped } = claim();
  assert.equal(result.ok, true);
  assert.deepEqual(stamped, [["/t", INTERACTIVE_SESSION]]);
});

test("A11-464: a ticket run, an undeclared repository and another session's tree are refused and stamp nothing", () => {
  for (const [why, over] of [
    ["ticket run", { env: { AGENT_ORG_TICKET: "A11-1" } }],
    ["undeclared", { git: () => "https://github.com/someone/else.git" }],
    ["named session", { env: { A11Y_SESSION: "worker-3" } }],
    ["other owner", { owner: () => "worker-3" }],
  ] as const) {
    const { result, stamped } = claim(over);
    assert.equal(result.ok, false, why);
    assert.match(result.message, /REFUSED[\s\S]*Nothing was stamped/, why);
    assert.deepEqual(stamped, [], why);
  }
  assert.equal(claim({ owner: () => INTERACTIVE_SESSION }).result.ok, true, "claiming again is harmless");
});

test("A11-464: pr:open takes the interactive owner and labels the pull request with it; an unstamped or unknown owner is still refused", () => {
  assert.equal(unstampableRefusal("create", INTERACTIVE_SESSION), null);
  assert.match(unstampableRefusal("create", null)!, /REFUSED -- no session could be named as its owner/);
  assert.match(unstampableRefusal("create", "worker-0")!, /not a live session/);
  const args = labelAfterCreate("create", ["--head", "x"], INTERACTIVE_SESSION, "x");
  assert.ok(args.flat().includes(`session:${INTERACTIVE_SESSION}`));
});

test("A11-464: the gate reads a session:interactive label as ended, so its orders go up the ladder and not to a session that does not exist", () => {
  const pr = { number: 5, labels: [{ name: `session:${INTERACTIVE_SESSION}` }], headRefName: "feature/x" };
  const [read] = withEndedLabels([pr], { agents: () => ["ceo"], ended: () => new Map(), say: () => {} });
  assert.equal(read.labelEnded, true);
  const [worker] = withEndedLabels([{ ...pr, labels: [{ name: "session:worker-3" }] }], { agents: () => ["ceo"], ended: () => new Map(), say: () => {} });
  assert.equal(worker.labelEnded, undefined, "control: a session not ended is untouched");
});
