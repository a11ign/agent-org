/**
 * no-token: none -- gh is a function in memory that answers as the contents API does; nothing reaches GitHub
 *
 * A11-505: one path of a repository read through the plugin's gh, as a GET with the ref in the address, decoded from base64 or fetched raw, and a 404 told apart from a read that could not be made
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { REPO_FILE_MAX_BYTES as CONTRACT_MAX_BYTES } from "../../src/plugins/contracts/code-host-repo-path.ts";
import { GhFailure, isRead } from "./gh.ts";
import { contentsAddress, readRepoPathAsync, REPO_FILE_MAX_BYTES, textOf } from "./repo-file.ts";

const SHA = "a".repeat(40);
const TEXT = "# Human waits\n\nA11-462's follow-ups.\n";

/** A `gh` that answers each of `answers` to its call in turn (a string is stdout; an object is a failure with that stderr), and the calls it was given. */
function ghOf(...answers: (string | { stderr: string })[]) {
  const calls: string[][] = [];
  const gh = async (args: string[]): Promise<string> => {
    calls.push(args);
    const answer = answers[calls.length - 1];
    if (answer === undefined) throw new Error(`no answer for gh ${args.join(" ")}`);
    if (typeof answer !== "string") throw new GhFailure(args, { status: 1, stdout: "", stderr: answer.stderr });
    return answer;
  };
  return { gh, calls };
}

const fileAnswer = (over: Record<string, unknown> = {}) => JSON.stringify({ type: "file", name: "human-waits.md", path: "docs/human-waits.md", sha: SHA, size: Buffer.byteLength(TEXT), encoding: "base64", content: Buffer.from(TEXT).toString("base64"), ...over });

test("A11-505: a file at the default branch is one GET with no ref and no field flag, decoded from base64", async () => {
  const { gh, calls } = ghOf(fileAnswer());
  const read = await readRepoPathAsync({ repository: "a11ign/agent-org", path: "docs/human-waits.md", ref: undefined }, gh);
  assert.deepEqual(calls, [["api", "-H", "Accept: application/vnd.github.object", "repos/a11ign/agent-org/contents/docs/human-waits.md"]]);
  assert.ok(isRead(calls[0]), "the read is a read, so the client may try it again");
  assert.deepEqual(read, { repository: "a11ign/agent-org", path: "docs/human-waits.md", ref: null, kind: "file", sha: SHA, size: Buffer.byteLength(TEXT), text: TEXT });
});

test("A11-505: a ref goes in the address's query, percent-encoded with each path segment, never as -f, so gh still GETs", async () => {
  const { gh, calls } = ghOf(fileAnswer());
  const read = await readRepoPathAsync({ repository: "a11ign/agent-org", path: "docs/a b#c.md", ref: "release/v1.0" }, gh);
  assert.deepEqual(calls, [["api", "-H", "Accept: application/vnd.github.object", "repos/a11ign/agent-org/contents/docs/a%20b%23c.md?ref=release%2Fv1.0"]]);
  assert.ok(!calls[0].some((arg) => ["-f", "-F", "--field", "--raw-field", "-X", "--method"].includes(arg)));
  assert.ok(isRead(calls[0]));
  assert.equal(read?.ref, "release/v1.0");
});

test("A11-505: the root is the contents address with no path", () => {
  assert.equal(contentsAddress({ repository: "a11ign/lab", path: "", ref: undefined }), "repos/a11ign/lab/contents");
  assert.equal(contentsAddress({ repository: "a11ign/lab", path: "", ref: "main" }), "repos/a11ign/lab/contents?ref=main");
});

test("A11-505: a file over 1 MB comes with no content, and is fetched again from the same address with the raw media type", async () => {
  const big = "x".repeat(80) + "\n";
  const { gh, calls } = ghOf(fileAnswer({ size: 2_000_000, encoding: "none", content: "" }), big);
  const read = await readRepoPathAsync({ repository: "a11ign/lab", path: "big.txt", ref: "main" }, gh);
  assert.deepEqual(calls, [["api", "-H", "Accept: application/vnd.github.object", "repos/a11ign/lab/contents/big.txt?ref=main"], ["api", "-H", "Accept: application/vnd.github.raw", "repos/a11ign/lab/contents/big.txt?ref=main"]]);
  assert.ok(isRead(calls[1]), "a header is not a field: the raw read is a GET too");
  assert.equal(read?.kind === "file" ? read.text : null, big);
});

test("A11-505: a file over the 10 MiB limit is too-large and is not downloaded", async () => {
  const { gh, calls } = ghOf(fileAnswer({ size: REPO_FILE_MAX_BYTES + 1, encoding: "none", content: "" }));
  const read = await readRepoPathAsync({ repository: "a11ign/lab", path: "huge.bin", ref: undefined }, gh);
  assert.equal(calls.length, 1);
  assert.deepEqual(read, { repository: "a11ign/lab", path: "huge.bin", ref: null, kind: "too-large", sha: SHA, size: REPO_FILE_MAX_BYTES + 1 });
});

test("A11-505: bytes with a NUL, or that are not UTF-8, are binary and their content is never answered", async () => {
  for (const bytes of [Buffer.from([0x50, 0x4e, 0x47, 0x00, 0x01]), Buffer.from([0xff, 0xfe, 0x41])]) {
    const { gh } = ghOf(fileAnswer({ size: bytes.length, content: bytes.toString("base64") }));
    assert.deepEqual(await readRepoPathAsync({ repository: "a11ign/lab", path: "logo.png", ref: undefined }, gh), { repository: "a11ign/lab", path: "logo.png", ref: null, kind: "binary", sha: SHA, size: bytes.length });
  }
  const raw = ghOf(fileAnswer({ size: 2_000_000, encoding: "none", content: "" }), "PNG��");
  assert.equal((await readRepoPathAsync({ repository: "a11ign/lab", path: "big.png", ref: undefined }, raw.gh))?.kind, "binary", "raw bytes that were not UTF-8 reach this as U+FFFD");
  assert.equal(textOf(Buffer.from("héllo")), "héllo");
});

test("A11-505: a directory is listed with its directories first, then by name", async () => {
  const { gh } = ghOf(JSON.stringify([
    { type: "file", name: "b.md", path: "docs/b.md", size: 3, sha: SHA }, { type: "dir", name: "z", path: "docs/z", size: 0, sha: SHA }, { type: "file", name: "a.md", path: "docs/a.md", size: 2, sha: SHA },
    { type: "dir", name: "adr", path: "docs/adr", size: 0, sha: SHA }, { type: "symlink", name: "l", path: "docs/l", size: 9, sha: SHA }, { type: "submodule", name: "s", path: "docs/s", size: 0, sha: SHA },
  ]));
  const read = await readRepoPathAsync({ repository: "a11ign/agent-org", path: "docs", ref: undefined }, gh);
  assert.equal(read?.kind, "directory", "a plain list is read too");
  assert.deepEqual(read?.kind === "directory" ? read.entries.map(({ name, type }) => `${type} ${name}`) : [], ["dir adr", "dir z", "file a.md", "file b.md", "symlink l", "submodule s"]);
});

test("A11-505: a symlink GitHub did not follow reads as its target, and a submodule as binary", async () => {
  const link = ghOf(JSON.stringify({ type: "symlink", name: "l", path: "l", sha: SHA, size: 9, target: "../outside" }));
  assert.deepEqual(await readRepoPathAsync({ repository: "a11ign/lab", path: "l", ref: undefined }, link.gh), { repository: "a11ign/lab", path: "l", ref: null, kind: "file", sha: SHA, size: 10, text: "../outside" });
  const sub = ghOf(JSON.stringify({ type: "submodule", name: "s", path: "s", sha: SHA, size: 0, submodule_git_url: "https://github.com/a11ign/x.git" }));
  assert.equal((await readRepoPathAsync({ repository: "a11ign/lab", path: "s", ref: undefined }, sub.gh))?.kind, "binary");
});

test("A11-505: GitHub's 404 is missing; any other failure, and an answer of another shape, is null (could not ask)", async () => {
  const notFound = ghOf({ stderr: "gh: Not Found (HTTP 404)\n" });
  assert.deepEqual(await readRepoPathAsync({ repository: "a11ign/lab", path: "nope.md", ref: undefined }, notFound.gh), { repository: "a11ign/lab", path: "nope.md", ref: null, kind: "missing" });
  const noRef = ghOf({ stderr: "gh: No commit found for the ref nope (HTTP 404)\n" });
  assert.equal((await readRepoPathAsync({ repository: "a11ign/lab", path: "README.md", ref: "nope" }, noRef.gh))?.kind, "missing");
  for (const answer of [{ stderr: "gh: Bad credentials (HTTP 401)\n" }, { stderr: "gh: Server Error (HTTP 502)\n" }, "not json", "null", JSON.stringify({ type: "file" }), JSON.stringify([{ type: "weird", name: "x", path: "x" }])]) {
    assert.equal(await readRepoPathAsync({ repository: "a11ign/lab", path: "README.md", ref: undefined }, ghOf(answer).gh), null, JSON.stringify(answer));
  }
  const thrown = async (): Promise<string> => { throw new Error("spawn gh ENOENT"); };
  assert.equal(await readRepoPathAsync({ repository: "a11ign/lab", path: "README.md", ref: undefined }, thrown), null);
});

test("A11-505: the first read asks for the object media type, which GitHub answers for a file of 1 to 100 MB, and which answers a directory as its entries", async () => {
  const { gh, calls } = ghOf(JSON.stringify({ type: "dir", name: "docs", path: "docs", sha: SHA, size: 0, entries: [{ type: "file", name: "a.md", path: "docs/a.md", size: 2, sha: SHA }] }));
  const read = await readRepoPathAsync({ repository: "a11ign/agent-org", path: "docs", ref: undefined }, gh);
  assert.deepEqual(calls, [["api", "-H", "Accept: application/vnd.github.object", "repos/a11ign/agent-org/contents/docs"]]);
  assert.ok(isRead(calls[0]));
  assert.deepEqual(read, { repository: "a11ign/agent-org", path: "docs", ref: null, kind: "directory", entries: [{ name: "a.md", path: "docs/a.md", type: "file", size: 2 }] });
});

test("A11-505: the plugin's own copy of the 10 MiB limit is the contract's", () => {
  assert.equal(REPO_FILE_MAX_BYTES, CONTRACT_MAX_BYTES);
});
