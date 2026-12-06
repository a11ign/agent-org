/**
 * A SIGN-OFF THAT SAYS "I CHECKED" IS WORTH NOTHING AND MUST BE REFUSED — #356.
 *
 * `ceo`'s ruling, 2026-09-07, after CODEOWNERS was found unusable here and actively dangerous: every
 * session pushes as the same account, so `gh pr review --approve` answers *"Can not approve your own pull
 * request"*, and `main` carried `require_code_owner_reviews: true` with no CODEOWNERS file — armed, and
 * inert only because no path had an owner.
 *
 * **The real argument is not that a review was impossible. It is that a review would have caught none of
 * the failures these paths have actually had.** `browserVersion` memoised on `bootConstant` and stale for
 * five days; `refreshBrowseBuffer` guarded on a flag nothing ever assigned; the census stripped at export
 * so no rule reading it could fire. Each is a correct-looking remedy, correctly commented, at the right
 * call site. A human approval passes all three.
 *
 * So the check asks for FACTS AND THEIR STATES. Naming a fact without a state is the "I checked" the
 * ruling refuses by name, and the test below drives exactly that case — it is the one a parser written in
 * a hurry gets wrong, because a body mentioning every fact id looks complete.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { signoffVerdict, isOwned, loadFacts } from "../owned-path-signoff.ts";
import { HOME_CHECKOUT } from "../project-config.ts";
import { trackedTopLevelDirs } from "../region-paths.ts";

const FACTS = {
  owned: ["packages/nvda-worker/", "packages/scorer/models/"],
  facts: [
    { id: "CAPTURE_PROTOCOL_VERSION", states: ["unchanged", "bumped"] },
    { id: "weights", states: ["unchanged", "changeset"] },
  ],
};

const SIGNED = "CAPTURE_PROTOCOL_VERSION: unchanged\nweights: unchanged\n";

test("a change to an owned path WITH a full sign-off is GREEN — the half that gets forgotten", () => {
  // Without this the check is a blanket refusal wearing a predicate's clothes, and the first thing anyone
  // does with a blanket refusal is route around it.
  const verdict = signoffVerdict({ changed: ["packages/nvda-worker/src/capture-core.ts"], body: SIGNED, facts: FACTS });
  assert.equal(verdict.code, 0, `expected SIGNED, got: ${verdict.reasons.join(" | ")}`);
});

test("a change to an owned path with NO sign-off is refused, and it names each missing fact", () => {
  const verdict = signoffVerdict({
    changed: ["packages/nvda-worker/src/capture-core.ts"], body: "Fixes a typo.", facts: FACTS,
  });
  assert.equal(verdict.code, 1);
  assert.match(verdict.reasons[0], /CAPTURE_PROTOCOL_VERSION/);
  assert.match(verdict.reasons[0], /weights/);
  assert.match(verdict.reasons[0], /say one of: unchanged, bumped/,
    "naming the fact is not enough -- it must say which states satisfy it, or the author cannot comply");
});

test("NAMING A FACT WITHOUT A STATE IS REFUSED — this is the 'I checked' case", () => {
  // The sharpest test here. A body that lists every fact id reads as complete and asserts nothing.
  const verdict = signoffVerdict({
    changed: ["packages/nvda-worker/src/capture-core.ts"],
    body: "I checked CAPTURE_PROTOCOL_VERSION and weights.",
    facts: FACTS,
  });
  assert.equal(verdict.code, 1, "a body naming every fact with no state must not pass");
  assert.match(verdict.reasons[0], /CAPTURE_PROTOCOL_VERSION/);
});

test("a change touching NO owned path is green without a sign-off", () => {
  const verdict = signoffVerdict({ changed: ["docs/README.md", "packages/agent-org/src/row-claim.ts"], body: "", facts: FACTS });
  assert.equal(verdict.code, 0, "the check must be silent on the ordinary case or it gets routed around");
});

test("a partial sign-off is refused, and names only what is missing", () => {
  const verdict = signoffVerdict({
    changed: ["packages/scorer/models/screenreader-scorer/weights.safetensors"],
    body: "CAPTURE_PROTOCOL_VERSION: unchanged\n", facts: FACTS,
  });
  assert.equal(verdict.code, 1);
  assert.match(verdict.reasons[0], /weights/);
  assert.doesNotMatch(verdict.reasons[0], /say one of: unchanged, bumped/,
    "a fact that IS stated must not be listed as missing -- a refusal that names satisfied work is noise");
});

test("ANY line naming a fact satisfies it, not just the FIRST — #603's own bug", () => {
  // A line explaining the fact (naming it, no state) precedes the line that actually declares its state.
  // `find` stops at the first naming line and reports this as unstated, which is FALSE.
  const body = [
    "CAPTURE_PROTOCOL_VERSION is the capture cache key; bumping it forces a full recapture.",
    "CAPTURE_PROTOCOL_VERSION: unchanged",
    "weights: unchanged",
  ].join("\n");
  const verdict = signoffVerdict({ changed: ["packages/nvda-worker/src/capture-core.ts"], body, facts: FACTS });
  assert.equal(verdict.code, 0, `expected SIGNED (a later line states it), got: ${verdict.reasons.join(" | ")}`);
});

test("CONTRADICTING states for the same fact across two lines is a real finding, refused with both quoted", () => {
  const body = [
    "CAPTURE_PROTOCOL_VERSION: unchanged",
    "Actually, CAPTURE_PROTOCOL_VERSION: bumped -- correcting the line above.",
    "weights: unchanged",
  ].join("\n");
  const verdict = signoffVerdict({ changed: ["packages/nvda-worker/src/capture-core.ts"], body, facts: FACTS });
  assert.equal(verdict.code, 1, "document order must not silently pick one of two disagreeing lines");
  assert.match(verdict.reasons.join("\n"), /CONTRADICTING/);
  assert.match(verdict.reasons.join("\n"), /CAPTURE_PROTOCOL_VERSION: unchanged/);
  assert.match(verdict.reasons.join("\n"), /CAPTURE_PROTOCOL_VERSION: bumped/);
});

// --- verified against REAL PR bodies, not synthesised fixtures (#584, #613) ---

/** #1604: these subtests read a11ign's own pull request bodies and owned-path list (docs/project-tree-dependency.md, row 1604). The fixture project has neither, so they skip there and run wherever the tracked `packages/` tree is present. */
const SKIP_FIXTURE = trackedTopLevelDirs().includes("packages") ? false
  : "the fixture project has no packages/ tree, so the recorded pull request bodies #584 and #613 and the owner's owned-path list do not exist there: these assert a11ign's own records";

const REAL_BODY_CASES = [
  { label: "#584", slug: "guest-paths-are-measured", body: "packages/lab/src/packaging/fixtures/pr-584-body.md", changed: "packages/nvda-worker/src/browsers.mjs" },
  { label: "#613", slug: "profile-identity-is-a-key", body: "packages/lab/src/packaging/fixtures/pr-613-body.md", changed: "packages/nvda-worker/src/browser-profile.mjs" },
];

// A loop, not testEach: testEach takes no options, and these tests must keep their `skip` on a fixture project.
for (const bodyCase of REAL_BODY_CASES) {
  test(`real body: ${bodyCase.label} (${bodyCase.slug}) states all four owned-path-facts on packages/nvda-worker/`, { skip: SKIP_FIXTURE }, () => {
    const body = readFileSync(join(HOME_CHECKOUT, bodyCase.body), "utf8");
    const real = loadFacts();
    assert.ok(real);
    const verdict = signoffVerdict({
      changed: [bodyCase.changed], body, facts: real,
    });
    assert.equal(verdict.code, 0, `expected SIGNED against ${bodyCase.label}'s real body, got: ${verdict.reasons.join(" | ")}`);
  });
}

test("a failed lookup is CANNOT_ASK, never a pass — `[]` and `null` differ", () => {
  for (const broken of [{ changed: null }, { body: null }, { facts: null }]) {
    const verdict = signoffVerdict({ changed: [], body: "", facts: FACTS, ...broken });
    assert.equal(verdict.code, 2, "a check that cannot ask must not report a pass");
    assert.match(verdict.reasons[0], /CANNOT SAY/);
  }
});

test("owned matching respects directory boundaries", () => {
  assert.equal(isOwned("packages/nvda-worker/src/x.mjs", ["packages/nvda-worker/"]), true);
  assert.equal(isOwned("packages/nvda-worker-notes/x.mjs", ["packages/nvda-worker/"]), false,
    "a prefix match without a boundary would own a directory nobody listed");
  assert.equal(isOwned("packages/lab/src/training/capture-cache.mjs",
    ["packages/lab/src/training/capture-cache.mjs"]), true, "a bare file path matches exactly");
});

test("THE REAL LIST LOADS, and it is the owner's rather than this file's", { skip: SKIP_FIXTURE }, () => {
  // The mechanism must not carry its own copy: `ceo` ruled the list IS orchestrator's expression of
  // ownership, so a second spelling here would drift from the thing it represents.
  const real = loadFacts();
  assert.ok(real, "docs/owned-path-facts.json must load -- absent or malformed is CANNOT_ASK, not empty");
  assert.ok(real.owned.includes("packages/nvda-worker/"),
    "the capture path is the one these failures happened on and must be owned");
  assert.ok(real.facts.some((f: { id: string }) => f.id === "CAPTURE_PROTOCOL_VERSION"),
    "the cache key that forces a full recapture must be a stated fact");
});
