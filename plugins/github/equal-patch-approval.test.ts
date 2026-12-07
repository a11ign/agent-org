// no-token: none -- `gh` and `git patch-id` are stubs the test writes; nothing is spawned and nothing reaches GitHub
// A11-482: the reviewer's approval that stands at an equal patch is read as the verdict door reads it: its account's verdicts only, an account whose newest review was dismissed lapses, the commit a verdict's opener names before the one
// GitHub attached it to, the patch ids of the diffs from the base compared, and a diff that is empty or would not read is "could not ask", never equal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gitPatchId, readEqualPatchApproval, type PatchIdOf } from "./equal-patch-approval.ts";

const URL_7 = "https://github.com/o/r/pull/7";
const REVIEWER = "a11ign-reviewer";
const OLD = "59e434ec11111111111111111111111111111111";
const HEAD = "a5da845122222222222222222222222222222222";
const OTHER = "0be0be0b33333333333333333333333333333333";

type StubReview = { state: string; login?: string; body?: string; commit?: string; at: string; url?: string };

const verdict = (commit: string, word = "convinced") => `**Review of #7 at \`${commit.slice(0, 8)}\`, by reviewer: ${word}.**\n\nAcceptance: ran.`;
const review = (over: Partial<StubReview> & Pick<StubReview, "state" | "at">): StubReview => ({ login: REVIEWER, body: verdict(OLD), commit: HEAD, url: `${URL_7}#r-${over.at}`, ...over });

/** A `gh` that answers the reviews (as the `--jq` program would print them), the base, and a diff per commit (`diffs`; a commit it does not name fails). Records each call. */
function stubGh(reviews: readonly StubReview[], diffs: Record<string, string>, { failReviews = false }: { failReviews?: boolean } = {}) {
  const calls: string[][] = [];
  const gh = async (args: string[]): Promise<string> => {
    calls.push(args);
    const path = args.find((arg) => arg.startsWith("repos/")) ?? "";
    if (path.includes("/reviews")) {
      if (failReviews) throw new Error("HTTP 502");
      return reviews.map((r) => JSON.stringify({ state: r.state, login: r.login, body: r.body, commit: r.commit, url: r.url, at: r.at })).join("\n") + "\n";
    }
    if (path.includes("/compare/")) return compareAnswer(path, diffs);
    return "main\n";
  };
  return { gh, calls };
}

/** The diff `diffs` holds for the commit the compare `path` ends at, which an abbreviated sha resolves as it does in the compare API; throws as `gh` fails for a commit it does not name. */
function compareAnswer(path: string, diffs: Record<string, string>): string {
  const commit = path.slice(path.lastIndexOf("...") + 3);
  const known = Object.keys(diffs).find((key) => key.startsWith(commit));
  if (known === undefined) throw new Error("HTTP 404");
  return diffs[known];
}

/** The patch id stub: a diff's id is its text, the empty diff has none. */
const idOf: PatchIdOf = async (diff) => (diff.trim() === "" ? null : `pid:${diff.trim()}`);

test("A11-482: the reviewer's approval at an earlier commit with the head's patch stands, named by the commit its opener names", async () => {
  const { gh } = stubGh([review({ state: "APPROVED", at: "2026-12-04T20:43:00Z" })], { [HEAD]: "the patch", [OLD]: "the patch" });
  assert.deepEqual(await readEqualPatchApproval(URL_7, HEAD, REVIEWER, gh, idOf), { commit: OLD.slice(0, 8), review: `${URL_7}#r-2026-12-04T20:43:00Z`, at: Date.parse("2026-12-04T20:43:00Z") },
    "the opener names 59e434ec; GitHub attached the review to the head, which is not what was reviewed (#3640)");
});

test("A11-482: the reviewer posting as its GitHub App, whose REST login is `a11ign-reviewer[bot]`, is the reviewer", async () => {
  const { gh } = stubGh([review({ state: "APPROVED", at: "2026-12-04T20:43:00Z", login: `${REVIEWER}[bot]` })], { [HEAD]: "p", [OLD]: "p" });
  assert.equal((await readEqualPatchApproval(URL_7, HEAD, REVIEWER, gh, idOf) as { commit: string }).commit, OLD.slice(0, 8));
});

test("A11-482: a verdict that names no commit is at the commit GitHub attached it to", async () => {
  const { gh } = stubGh([review({ state: "APPROVED", at: "2026-12-04T20:43:00Z", body: "**Review of #7 at the old head, by reviewer: convinced.**", commit: OLD })], { [HEAD]: "p", [OLD]: "p" });
  assert.equal((await readEqualPatchApproval(URL_7, HEAD, REVIEWER, gh, idOf) as { commit: string }).commit, OLD);
});

test("A11-482: an approval whose patch differs from the head's is none", async () => {
  const { gh } = stubGh([review({ state: "APPROVED", at: "2026-12-04T20:43:00Z" })], { [HEAD]: "new work", [OLD]: "the patch" });
  assert.equal(await readEqualPatchApproval(URL_7, HEAD, REVIEWER, gh, idOf), "none");
});

test("A11-482: only the reviewer's verdicts count: another account's approval, and one that does not open as a verdict, are none, and no diff is read for them", async () => {
  const { gh, calls } = stubGh([
    review({ state: "APPROVED", at: "2026-12-04T20:43:00Z", login: "a-person" }),
    review({ state: "APPROVED", at: "2026-12-04T20:44:00Z", body: "approved for the workflow change only" }),
  ], { [HEAD]: "p", [OLD]: "p" });
  assert.equal(await readEqualPatchApproval(URL_7, HEAD, REVIEWER, gh, idOf), "none");
  assert.deepEqual(calls.filter((args) => args.some((arg) => arg.includes("/compare/"))), []);
});

test("A11-482: an approval the same account's later dismissal lapsed does not stand (#4029)", async () => {
  const { gh } = stubGh([review({ state: "APPROVED", at: "2026-12-04T20:43:00Z" }), review({ state: "DISMISSED", at: "2026-12-04T21:00:00Z", body: "" })], { [HEAD]: "p", [OLD]: "p" });
  assert.equal(await readEqualPatchApproval(URL_7, HEAD, REVIEWER, gh, idOf), "none");
});

test("A11-482: the newest verdict at an equal patch decides: a block after the approval carries nothing", async () => {
  const { gh } = stubGh([
    review({ state: "APPROVED", at: "2026-12-04T20:43:00Z" }),
    review({ state: "CHANGES_REQUESTED", at: "2026-12-04T21:00:00Z", body: verdict(OTHER, "not convinced") }),
  ], { [HEAD]: "p", [OLD]: "p", [OTHER]: "p" });
  assert.equal(await readEqualPatchApproval(URL_7, HEAD, REVIEWER, gh, idOf), "none");
});

test("A11-482: a review at the head itself is not an earlier commit: none, and nothing is compared", async () => {
  const { gh, calls } = stubGh([review({ state: "APPROVED", at: "2026-12-04T20:43:00Z", body: verdict(HEAD) })], {});
  assert.equal(await readEqualPatchApproval(URL_7, HEAD, REVIEWER, gh, idOf), "none");
  assert.equal(calls.length, 1, "only the reviews were read");
});

test("A11-482: an empty diff, a diff that would not read, and reviews that would not read are null: never read as equal", async () => {
  const empty = stubGh([review({ state: "APPROVED", at: "2026-12-04T20:43:00Z" })], { [HEAD]: "", [OLD]: "" });
  assert.equal(await readEqualPatchApproval(URL_7, HEAD, REVIEWER, empty.gh, idOf), null, "two empty diffs are not one patch");
  const unread = stubGh([review({ state: "APPROVED", at: "2026-12-04T20:43:00Z" })], { [HEAD]: "p" });
  assert.equal(await readEqualPatchApproval(URL_7, HEAD, REVIEWER, unread.gh, idOf), null, "the approval's diff would not read");
  const failed = stubGh([], {}, { failReviews: true });
  assert.equal(await readEqualPatchApproval(URL_7, HEAD, REVIEWER, failed.gh, idOf), null);
  assert.equal(await readEqualPatchApproval("https://example.com/7", HEAD, REVIEWER, failed.gh, idOf), null, "an address that is no pull request");
});

test("A11-482: `git patch-id --stable` is given the diff on its input, its first field is the id, and an empty diff or a failed git has none", async () => {
  const given: string[] = [];
  const ok = gitPatchId(async (input) => { given.push(input); return { status: 0, stdout: "abc123 0000000000000000000000000000000000000000\n" }; });
  assert.equal(await ok("diff --git a/x b/x\n"), "abc123");
  assert.deepEqual(given, ["diff --git a/x b/x\n"]);
  assert.equal(await ok("  \n"), null);
  assert.equal(given.length, 1, "an empty diff is not run");
  assert.equal(await gitPatchId(async () => ({ status: 1, stdout: "" }))("diff"), null);
});
