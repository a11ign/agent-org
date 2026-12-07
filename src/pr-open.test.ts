// no-token: gh -- `sendToGitHub` is given a `run` that throws what `plugins/github/wrapper/gh` exits with, and the code host is the fake one (A11-160, step 9): its argument builders answer
// fake argument lists that name the step, so these cases hold the ORDER and the FACTS the caller hands the code host (the branch it read once, the arguments the author gave); what the real
// argument lists are is `plugins/github/rows/pullwork-rows.test.ts`. No real `gh` starts.
//
// (#4898) A RATE-LIMITED `pr create` IS HELD, NOT FAILED. `plugins/github/wrapper/gh` exits 75 for a write it queued; pr-open must then (1) not call that a failure,
// (2) attach the arm and the session label to the held entry so they are made after the create does, and (3) tell the author in words that stop a
// second copy and a question to a human. The ordinary failure beside it is the positive control: a `gh` that fails for another reason is still
// exit 1, "nothing sent", with the cause.

import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "./lib/tmp-fixture.ts";
import { armAfterCreate, checkRegion, draftRefusal, EXIT_NOTHING_SENT, EXIT_QUEUED, labelAfterCreate, main, readQueuedEntry, sendToGitHub } from "./pr-open.ts";
import { REPO } from "./project-identity.ts";
import { QUEUED_EXIT } from "./gh-ledger.ts";
import { forgetActivation, substituteCodeHost } from "./plugins/active.ts";
import { createFakeCodeHost } from "./plugins/fakes/code-host.ts";

// The code host is the fake one: `armAfterCreate`, `labelAfterCreate` and the write of the pull request itself ask its rows for the arguments, and a fake answers `fake-...` argument lists that name the step.
beforeEach(() => substituteCodeHost(createFakeCodeHost()));
afterEach(() => forgetActivation());

const HELD = { dir: "/q", id: "1790000000-42", resetAt: Date.parse("2026-10-10T23:15:07Z") / 1000 };
const refusedWith = (status: number | undefined) => () => { throw Object.assign(new Error("gh refused"), { status }); };

const send = (mode: string, rest: string[], over: Partial<Parameters<typeof sendToGitHub>[2]> & { status?: number } = {}) => {
  const said: string[] = [];
  const ran: string[][] = [];
  const attached: { entry: { dir: string; id: string; }; steps: string[][]; }[] = [];
  const code = sendToGitHub(mode, rest, {
    run: (a) => { ran.push(a); refusedWith("status" in over ? over.status : QUEUED_EXIT)(); },
    git: (a) => (a.includes("--abbrev-ref") ? "agent/x" : "abc1234"), err: (line) => { said.push(line); },
    owner: () => "ceo", labelExists: () => true, queued: () => HELD,
    attach: (entry, steps) => { attached.push({ entry, steps }); }, ...over,
  });
  return { code, said: said.join(""), ran, attached };
};

test("#4898: a create the wrapper HELD returns the queued code, says QUEUED NOT FAILED, and does not tell the author to retry or ask", () => {
  const outcome = send("create", ["--head", "agent/x", "--title", "t", "--body", "b"]);
  assert.equal(outcome.code, EXIT_QUEUED);
  assert.equal(EXIT_QUEUED, QUEUED_EXIT, "the code the wrapper exits and the code this CLI exits are one number");
  assert.notEqual(outcome.code, EXIT_NOTHING_SENT, "a held call is not 'nothing sent': a caller reading 1 would send it again");
  assert.match(outcome.said, /QUEUED, NOT FAILED/);
  assert.match(outcome.said, /1790000000-42 after 23:15:07Z/, "the entry and the time it is made");
  assert.match(outcome.said, /Do NOT rerun pr-open/);
  assert.match(outcome.said, /do not ask a human/);
  assert.doesNotMatch(outcome.said, /retry the same command|nothing was sent, so/i);
  assert.deepEqual(outcome.ran.map((a) => a[1]), ["create"], "only the create was attempted: the arm of a PR that does not exist yet is never run now");
});

test("#4898: the arm and the owner label are ATTACHED to the held entry, in order, and only for a create", () => {
  const outcome = send("create", ["--head", "agent/x", "--title", "t", "--body", "b"]);
  assert.equal(outcome.attached.length, 1);
  assert.deepEqual(outcome.attached[0].entry, HELD);
  const heads = outcome.attached[0].steps.map((s) => s[0]);
  assert.deepEqual(heads, ["fake-arm", "fake-label"], "arm first, then the session label");
  assert.ok(outcome.attached[0].steps[1].includes("session:ceo"));
  assert.ok(outcome.attached[0].steps[0].includes("--head"), "the arm is built from the arguments the author gave");
  assert.doesNotMatch(outcome.said, /NOT ATTACHED/);

  const draft = send("create", ["--draft", "--head", "agent/x"]);
  assert.deepEqual(draft.attached[0].steps.map((s) => s[0]), ["fake-label"], "a draft is not armed, but is still labelled");

  const missing = send("create", ["--draft", "--head", "agent/x"], { labelExists: () => false });
  assert.deepEqual(missing.attached[0].steps.map((s) => s[0]), ["fake-label-create", "fake-label"], "a label the repository lacks is created first");
  assert.deepEqual(missing.attached[0].steps[0], ["fake-label-create", "session:ceo", "The session that owns the pull request (pr:open)", ""], "with the name, the description and no repository");
  const aimed = send("create", ["--draft", "--head", "agent/x", "--repo", "a11ign/second-half"], { labelExists: (name, repo) => repo === undefined || name === "" });
  assert.equal(aimed.attached[0].steps[0][3], "a11ign/second-half", "the repository is asked about and created in is the one the author named");

  const edit = send("edit", ["12", "--body", "b"]);
  assert.equal(edit.code, EXIT_QUEUED);
  assert.deepEqual(edit.attached, [], "an edit has nothing to follow it");
});

test("#4898: follow-ups that cannot travel with the entry are SAID, with the one thing left to do by hand", () => {
  const lost = send("create", ["--head", "agent/x"], { queued: () => null });
  assert.equal(lost.code, EXIT_QUEUED);
  assert.match(lost.said, /NOT ATTACHED: the entry the wrapper held could not be found/);
  assert.match(lost.said, /arm and label it by hand/);
  assert.deepEqual(lost.attached, []);

  const broken = send("create", ["--head", "agent/x"], { attach: () => { throw new Error("ENOSPC"); } });
  assert.equal(broken.code, EXIT_QUEUED, "the call is still held; only its follow-ups are lost");
  assert.match(broken.said, /NOT ATTACHED: .*ENOSPC/);
});

test("#4898: POSITIVE CONTROL -- any other failure of the create is still exit 1, nothing sent, with the cause, and attaches nothing", () => {
  for (const status of [1, 4, undefined]) {
    const outcome = send("create", ["--head", "agent/x"], { status });
    assert.equal(outcome.code, EXIT_NOTHING_SENT, `status ${status}`);
    assert.doesNotMatch(outcome.said, /QUEUED/);
    assert.match(outcome.said, /gh refused/);
    assert.deepEqual(outcome.attached, []);
  }
});

test("#4898: the queued entry the wrapper leaves is read back; no file, or a torn one, is 'not held' and never a guess", () => {
  const dir = tmpDir("pr-open-queued-");
  const good = join(dir, "good");
  writeFileSync(good, "/home/agent/workers/gh/refused-queue\t1790000000-42\t1790003600\n");
  assert.deepEqual(readQueuedEntry(good), { dir: "/home/agent/workers/gh/refused-queue", id: "1790000000-42", resetAt: 1790003600 });
  assert.equal(existsSync(good), false, "reading consumes it, so the next call cannot read this one's entry");
  assert.equal(readQueuedEntry(good), null);
  assert.equal(readQueuedEntry(join(dir, "absent")), null);
  const torn = join(dir, "torn");
  writeFileSync(torn, "/home/agent/workers/gh/refused-queue\t1790000000-42\tsoon\n");
  assert.equal(readQueuedEntry(torn), null);
});

test("#4898 THROUGH THE DEFAULT `run`: the code host's runner is asked for the terminal and the two variables the wrapper reads, and a held call is reported held with the entry the wrapper left", () => {
  // The wrapper is a process, and a fake has none: the runner the code host makes for pr-open stands in for it here, leaving its entry where it was told and exiting 75 as the wrapper does for a call it queued.
  // The real process (the status, the terminal, the variables on the child alone) is `plugins/github/rows/runners-inherit.test.ts`.
  const asked: { request: Parameters<NonNullable<ReturnType<typeof createFakeCodeHost>["rows"]>["runnerWith"]>[0]; args: readonly string[] }[] = [];
  const base = createFakeCodeHost();
  const dir = tmpDir("pr-open-queued-run-");
  const host = { ...base, rows: { ...base.rows!, runnerWith: (request: any) => (args: readonly string[]) => {
    asked.push({ request, args });
    writeFileSync(request.env.A11Y_GH_QUEUED_TO, `${dir}\t9-9\t1790003600\n`);
    throw Object.assign(new Error("held"), { status: QUEUED_EXIT });
  } } };
  substituteCodeHost(host);
  const said: string[] = [];
  const attached: string[][][] = [];
  const code = sendToGitHub("create", ["--draft", "--head", "agent/x"], { git: () => "x", err: (line) => { said.push(line); }, owner: () => null,
    attach: (_entry, steps) => { attached.push(steps); } });
  assert.equal(code, EXIT_QUEUED);
  assert.match(said.join(""), /QUEUED, NOT FAILED.*as 9-9 after/s);
  assert.equal(asked.length, 1, "the create was made once and not repeated");
  const [call] = asked;
  assert.deepEqual(call?.args, ["fake-pull-write", "create", "--draft", "--head", "agent/x"]);
  assert.equal(call?.request?.inherit, true, "the author sees what gh says");
  assert.equal(call?.request?.env?.A11Y_PR_OPEN, "1", "the variable the wrapper refuses a create without");
  assert.match(call?.request?.env?.A11Y_GH_QUEUED_TO ?? "", /pr-open-queued-/, "the file the wrapper leaves its entry in");
  assert.equal(existsSync(call?.request?.env?.A11Y_GH_QUEUED_TO ?? ""), false, "read back, and so consumed");
});

// #4968: a PR opens READY and ARMED unless the author says --draft. These run the wrapper's own success path, with a `run` that records argv.
const sendOk = (mode: string, rest: string[]) => {
  const ran: string[][] = [];
  const code = sendToGitHub(mode, rest, { run: (a) => { ran.push(a); }, git: () => "abc1234", err: () => {}, owner: () => null, labelExists: () => true });
  return { code, ran };
};

test("#4968: a create without --draft sends no --draft and is armed straight after", () => {
  const outcome = sendOk("create", ["--head", "agent/x", "--title", "t", "--body", "b"]);
  assert.equal(outcome.code, 0);
  assert.ok(!outcome.ran[0].includes("--draft"), "the wrapper never adds --draft");
  assert.equal(outcome.ran[1][0], "fake-arm", "armed at creation, as a docs-and-tests PR always was");
  assert.deepEqual(outcome.ran[1].slice(2), ["--head", "agent/x", "--title", "t", "--body", "b"], "the arm is built from the arguments the author gave");
});

test("#4968: an explicit --draft creates a draft that is NOT armed", () => {
  const outcome = sendOk("create", ["--draft", "--head", "agent/x", "--title", "t", "--body", "b"]);
  assert.ok(outcome.ran[0].includes("--draft"), "the explicit not-now is passed through");
  assert.deepEqual(outcome.ran.map((a) => a[1]), ["create"], "no merge step follows a draft");
  assert.equal(outcome.ran.some((a) => a[0] === "fake-arm"), false);
  assert.deepEqual(armAfterCreate("create", ["--draft"]), []);
});

test("#4968: edit never arms, draft or not", () => {
  const outcome = sendOk("edit", ["--body", "b"]);
  assert.deepEqual(outcome.ran.map((a) => a[1]), ["edit"]);
  assert.deepEqual(armAfterCreate("edit", ["--head", "agent/x"]), []);
  assert.equal(armAfterCreate("create", ["--head", "agent/x"]).length, 1, "positive control: a plain create does arm");
  assert.deepEqual(labelAfterCreate("edit", ["--head", "agent/x"], "ceo"), [], "nor does an edit label");
});

// agent-org#923: a `Closes` of a row whose Region spans two repositories is refused while another repository's open pull request names that row,
// because that half is still open. `checkRegion` is pure over its seams, so the cases drive it directly; the last one drives `main`, which is where
// `openPulls` is wired (for `create` only), so a refusal there is the wiring working and not just the check.
const SECOND = "a11ign/second-half";
const CODE = [{ key: "agent-org", repo: REPO }, { key: "second", repo: SECOND }];
const ROW = `${REPO}#923`;
const regionRow = (paths: string[]) => `## What it is\n\nx\n\n## Region\n\n\`\`\`\n${paths.join("\n")}\n\`\`\`\n\n## Acceptance\n\nx\n`;
const SPANS = regionRow(["agent-org:src/row-file.ts", "second:src/other.ts"]);
const ONE_REPO = regionRow(["agent-org:src/row-file.ts"]);
const ACCEPTANCE_FILE_923 = ".acceptance/agent~pr-open-refuses-a-agent-org-923.md";
type Pull = { number: number; body: string; };
const openIn = (repo: string, pulls: Pull[]) => (asked: string): Pull[] | null => (asked === repo ? pulls : []);
const SECOND_NAMES_ROW: Pull[] = [{ number: 4969, body: `Closes ${ROW}\n` }];

/** A `git` that answers what the Region check and `main` ask: the diff (`changed`), the added Acceptance file, and the head reads. */
const gitFor923 = (changed: string[]) => (args: string[]) => {
  if (args[0] === "diff") return (args.includes("--diff-filter=A") ? [ACCEPTANCE_FILE_923] : changed).join("\0");
  if (args[0] === "remote") return "deadbeef";
  if (args.includes("--abbrev-ref")) return "agent/pr-open-refuses-a-agent-org-923";
  if (args.includes("--short")) return "abc1234";
  return "deadbeef";
};

const checkWith = (openPulls: (repo: string) => Pull[] | null, { body = SPANS, changed = ["src/row-file.ts"] } = {}) =>
  checkRegion("Closes #923\n", ["--repo", REPO], { git: gitFor923(changed), rowBody: () => body, rootFiles: new Set(), code: CODE, openPulls });

test("#923 done-when 1 (POSITIVE CONTROL): a Closes of a two-repository row, with an open pull request in the other repository naming the row, is REFUSED, "
  + "and the refusal names that pull request and the `Closes: none -- first half of` spelling", () => {
  const outcome = checkWith(openIn(SECOND, SECOND_NAMES_ROW));
  assert.ok(outcome.refusal !== null, "refused");
  assert.equal(outcome.note, null);
  assert.ok(outcome.refusal.includes(`${SECOND}#4969`), "the pull request that holds the other half is named");
  assert.ok(outcome.refusal.includes(`Closes: none -- first half of ${ROW}`), "the spelling for this pull request is named");
});

test("#923 POSITIVE CONTROL (Refs): a `Refs` line in the other half's open pull request names the row too, and refuses", () => {
  const outcome = checkWith(openIn(SECOND, [{ number: 4970, body: `Refs ${ROW}\n` }]));
  assert.ok(outcome.refusal !== null && outcome.refusal.includes(`${SECOND}#4970`));
});

test("#923 done-when 2 (NEGATIVE CONTROL): the same row with NO other open pull request passes", () => {
  const outcome = checkWith(openIn(SECOND, []));
  assert.equal(outcome.refusal, null, "nothing names the row, so the Closes stands");
  assert.notEqual(outcome.note, null, "and the pass says what it read");
});

test("#923 done-when 2 (NEGATIVE CONTROL): a single-repository row passes, even with an open pull request in the other repository naming it", () => {
  const outcome = checkWith(openIn(SECOND, SECOND_NAMES_ROW), { body: ONE_REPO });
  assert.equal(outcome.refusal, null, "one repository's Region has no other half to be open");
});

test("#923 done-when 2 (NEGATIVE CONTROL): an open pull request that names ANOTHER row does not refuse", () => {
  const outcome = checkWith(openIn(SECOND, [{ number: 4971, body: `Closes ${REPO}#924\n` }]));
  assert.equal(outcome.refusal, null);
});

test("#923 done-when 2 (NEGATIVE CONTROL): an unreadable open-pull list REFUSES, naming the repository whose list it could not read", () => {
  const outcome = checkWith(() => null);
  assert.ok(outcome.refusal !== null, "refused, not passed as an empty list");
  assert.ok(outcome.refusal.includes(SECOND), "the repository is named");
  assert.match(outcome.refusal, /could not be read/);
});

test("#923 POSITIVE CONTROL (main): `create` of that Closes is refused by pr-open before anything is sent, and the Acceptance does not run", () => {
  const body = `## Acceptance\n\nnode -e "process.exit(0)"\n\nCloses #923\nMutation: none -- these tests drive the Region check\nDraft-because: the Region check is under test, not a review\n`;
  const argv = ["create", "--draft", "--repo", REPO, "--body", body];
  const sent: string[][] = [];
  const err: string[] = [];
  let acceptance = 0;
  const code = main(argv, {
    run: (args: string[]) => { sent.push(args); },
    git: gitFor923(["src/row-file.ts"]),
    prHead: () => ({ ref: "agent/pr-open-refuses-a-agent-org-923", oid: "deadbeef" }),
    runAcceptance: () => { acceptance += 1; return 0; },
    readFile: () => body,
    rowBody: () => SPANS,
    rootFiles: new Set(),
    code: CODE,
    owner: () => "ceo",
    login: () => "a11ign-ai-workers",
    openPulls: openIn(SECOND, SECOND_NAMES_ROW),
    out: () => {},
    err: (line: string) => { err.push(line); },
  });
  assert.equal(code, EXIT_NOTHING_SENT);
  assert.deepEqual(sent, [], "nothing was sent to GitHub");
  assert.equal(acceptance, 0, "refused before the Acceptance ran");
  assert.ok(err.join("").includes(`Closes: none -- first half of ${ROW}`));
});

// a11ign#5036: `--draft` is refused unless the body says why. `main` is driven with the real body check mocked out of the way by refusing
// BEFORE it: the refusal comes ahead of the Acceptance and of anything sent, so no acceptance runner or `gh` is reachable on the refused path.
const draftMain = (argv: string[]) => {
  const sent: string[][] = [];
  const err: string[] = [];
  let acceptance = 0;
  const code = main(argv, {
    run: (args: string[]) => { sent.push(args); }, git: () => "", runAcceptance: () => { acceptance += 1; return 0; },
    readFile: () => "", owner: () => "ceo", login: () => "a11ign-ai-workers", out: () => {}, err: (line: string) => { err.push(line); },
  });
  return { code, sent, acceptance, said: err.join("") };
};

test("a11ign#5036: `--draft` with no Draft-because line is REFUSED before anything is sent or run, and the remedy is named", () => {
  const outcome = draftMain(["create", "--draft", "--repo", REPO, "--title", "t", "--body", "## Acceptance\n\ntrue\n\nCloses #1\n"]);
  assert.equal(outcome.code, EXIT_NOTHING_SENT);
  assert.deepEqual(outcome.sent, [], "nothing was sent to GitHub");
  assert.equal(outcome.acceptance, 0, "refused before the Acceptance ran");
  assert.match(outcome.said, /--draft` without a reason/);
  assert.match(outcome.said, /Draft-because: <reason>/);
});

test("a11ign#5036: a Draft-because line with a reason lets `--draft` through, and an EMPTY one does not", () => {
  const body = (line: string) => `## Acceptance\n\ntrue\n\nCloses #1\n${line}\n`;
  assert.equal(draftRefusal("create", ["--draft"], body("Draft-because: work in progress, do not review")), null);
  assert.equal(draftRefusal("create", ["--draft"], body("Draft-because:   ")) === null, false, "a label with no reason is not a reason");
  assert.equal(draftRefusal("create", ["--draft"], body("not a Draft-because: line in prose")) === null, false, "the line starts the line");
});

test("a11ign#5036 (NEGATIVE CONTROL): a create without --draft, and an edit, are never refused for a missing reason", () => {
  assert.equal(draftRefusal("create", ["--head", "agent/x"], "no reason, and no draft"), null);
  assert.equal(draftRefusal("edit", ["--draft"], "an edit has no --draft to explain"), null);
});

// agent-org#952: `pr:open create --repo R` with no `--head` armed with `gh pr merge --auto --merge --repo R` and NO selector, which gh refuses
// ("argument required when using the --repo flag"), so the PR was left unarmed and its session label never ran. The create was made from the
// tree's own branch, so the arm and the label name that branch when `--repo` is given. Without `--repo` the argv is what it always was.
const AGENT_ORG_REPO = "a11ign/agent-org";
test("#952: the arm and the label are built from the tree's branch AND the arguments the author gave, which is the code host's to turn into the steps (the real argument lists: plugins/github/rows/pullwork-rows.test.ts)", () => {
  assert.deepEqual(armAfterCreate("create", ["--repo", AGENT_ORG_REPO, "--title", "t"], "agent/x"), [["fake-arm", "agent/x", "--repo", AGENT_ORG_REPO, "--title", "t"]]);
  assert.deepEqual(labelAfterCreate("create", ["--repo", AGENT_ORG_REPO], "ceo", "agent/x"), [["fake-label", "session:ceo", "agent/x", "--repo", AGENT_ORG_REPO]]);
});

test("#952 (NEGATIVE CONTROL): --draft arms nothing with --repo, and an owner who is not a live session labels nothing", () => {
  assert.deepEqual(armAfterCreate("create", ["--draft", "--repo", AGENT_ORG_REPO], "agent/x"), []);
  assert.deepEqual(labelAfterCreate("create", ["--repo", AGENT_ORG_REPO], null, "agent/x"), [], "a tree nobody stamped");
  assert.deepEqual(labelAfterCreate("create", ["--repo", AGENT_ORG_REPO], "nobody-lives-here", "agent/x"), [], "an owner no live session answers for");
});

test("#952 THROUGH sendToGitHub: the arm and the label of a `--repo` create reach `run` naming the branch", () => {
  const ran: string[][] = [];
  const rest = ["--repo", AGENT_ORG_REPO, "--title", "t", "--body", "b"];
  const code = sendToGitHub("create", rest, {
    run: (a) => { ran.push(a); }, git: (a) => (a.includes("--abbrev-ref") ? "agent/x" : "abc1234"), err: () => {},
    owner: () => "ceo", labelExists: () => true,
  });
  assert.equal(code, 0);
  assert.deepEqual(ran, [["fake-pull-write", "create", ...rest], ["fake-arm", "agent/x", ...rest], ["fake-label", "session:ceo", "agent/x", ...rest]]);
});

test("#952 (READ ONCE): the tree's branch is read once per create, and the arm and the label name that one read", () => {
  // Each read answers with a new branch, so a second read would make the arm and the label disagree.
  const ran: string[][] = [];
  let reads = 0;
  const git = (a: string[]) => (a.includes("--abbrev-ref") ? `agent/${++reads}` : "abc1234");
  const code = sendToGitHub("create", ["--repo", AGENT_ORG_REPO, "--title", "t", "--body", "b"], {
    run: (a) => { ran.push(a); }, git, err: () => {}, owner: () => "ceo", labelExists: () => true,
  });
  assert.equal(code, 0);
  assert.equal(reads, 1);
  assert.deepEqual([ran[1][1], ran[2][2]], ["agent/1", "agent/1"], "the arm and the label name one branch");
});

test("#952 (NO READ OUTSIDE CREATE): an edit reads no branch at all, so the happy path pays no git subprocess it does not use", () => {
  let reads = 0;
  const git = (a: string[]) => { if (a.includes("--abbrev-ref")) reads++; return "abc1234"; };
  const ran: string[][] = [];
  const code = sendToGitHub("edit", ["42", "--repo", AGENT_ORG_REPO, "--title", "t"], {
    run: (a) => { ran.push(a); }, git, err: () => {}, owner: () => "ceo", labelExists: () => true,
  });
  assert.equal(code, 0);
  assert.equal(reads, 0);
  assert.deepEqual(ran, [["fake-pull-write", "edit", "42", "--repo", AGENT_ORG_REPO, "--title", "t"]]);
});
