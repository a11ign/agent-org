/**
 * no-token: none -- the board is a fake in memory whose route reads the fake code host through `mcpRoutes`; no real instance, GitHub or network is reached
 *
 * A11-505: repo_file reads one file or folder of a repository the board works in, capped at 200 KB by whole lines, with lines to read the rest
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { testEach } from "../lib/test-each.ts";
import type { RepoPathRead } from "../plugins/contracts/code-host-repo-path.ts";
import { createFakeCodeHost } from "../plugins/fakes/code-host.ts";
import { repoPathKey } from "../plugins/fakes/code-host-repo-path.ts";
import { mcpRoutes } from "../ticket-mode/mcp-routes.ts";
import { CONCISE_BYTES, DETAIL_BYTES } from "./cap.ts";
import { type Call, fakeBoard } from "./fake-board.test.support.ts";
import { rangeOf, repoFileTools } from "./repo-file-tool.ts";

const SHA = "abcdef1".padEnd(40, "0");
const REPOSITORIES = ["a11ign/agent-org", "a11ign/lab"];

/** A file of `count` lines, each `line <n>` padded to `width` characters. */
const fileOf = (count: number, width = 0): string => Array.from({ length: count }, (_, at) => `line ${at + 1}`.padEnd(width, ".")).join("\n") + "\n";

/** `repo_file` called with `args` against a board whose `/api/repo-file` is the real route over a fake code host holding `answers`: its answer, the calls it sent and what the code host was asked. */
async function call(args: Record<string, unknown>, answers: readonly RepoPathRead[]): Promise<Readonly<{ text: string; isError?: boolean; calls: Call[]; asked: readonly unknown[] }>> {
  const host = createFakeCodeHost();
  for (const answer of answers) host.repoPaths.answers.set(repoPathKey(answer.repository, answer.path, answer.ref ?? undefined), answer);
  const deps = { source: {} as never, now: () => 0, codeHost: host, repositories: async () => REPOSITORIES };
  const routed = async (path: string) => {
    const [bare, query] = path.split("?");
    return (await mcpRoutes(deps, "GET", bare, {}, new URLSearchParams(query))) ?? [404, { error: "no route" }];
  };
  const calls: Call[] = [];
  const board = { ...fakeBoard({}), read: async (path: string) => {
    calls.push({ method: "GET", path });
    const [status, value] = await routed(path);
    if (status >= 400) throw new Error(String((value as { error: string }).error));
    return value;
  } };
  const [tool] = repoFileTools({ board });
  return { ...(await tool.call(args)), calls, asked: host.repoPaths.asked };
}

const fileRead = (text: string, over: Partial<RepoPathRead> = {}): RepoPathRead =>
  ({ repository: "a11ign/agent-org", path: "docs/human-waits.md", ref: null, kind: "file", sha: SHA, size: Buffer.byteLength(text), text, ...over }) as RepoPathRead;

test("A11-505: the Done-when's call answers a 242-line, 36 KB file whole: a head line naming the default branch and the blob, then its lines verbatim", async () => {
  const text = fileOf(242, 150);
  assert.ok(Buffer.byteLength(text) > 36_000);
  const answer = await call({ repo: "agent-org", path: "docs/human-waits.md" }, [fileRead(text)]);
  assert.deepEqual(answer.calls, [{ method: "GET", path: "/api/repo-file?repo=agent-org&path=docs%2Fhuman-waits.md" }]);
  assert.deepEqual(answer.asked, [{ repository: "a11ign/agent-org", path: "docs/human-waits.md", ref: undefined }], "no ref: the default branch");
  assert.equal(answer.isError, undefined);
  assert.equal(answer.text, `a11ign/agent-org:docs/human-waits.md at the default branch (abcdef1): lines 1-242 of 242, ${Buffer.byteLength(text)} bytes\n${text.slice(0, -1)}`);
});

test("A11-505: a ref is sent to the route and named in the head line", async () => {
  const answer = await call({ repo: "a11ign/lab", path: "README.md", ref: "v1.2.3" }, [fileRead("hi\n", { repository: "a11ign/lab", path: "README.md", ref: "v1.2.3" })]);
  assert.deepEqual(answer.calls, [{ method: "GET", path: "/api/repo-file?repo=a11ign%2Flab&path=README.md&ref=v1.2.3" }]);
  assert.deepEqual(answer.asked, [{ repository: "a11ign/lab", path: "README.md", ref: "v1.2.3" }]);
  assert.equal(answer.text, "a11ign/lab:README.md at v1.2.3 (abcdef1): lines 1-1 of 1, 3 bytes\nhi");
});

test("A11-505: a file over 200 KB is cut by whole lines, and its last line says which lines were left out and the lines that reads them", async () => {
  const text = fileOf(3000, 100);
  const answer = await call({ repo: "agent-org", path: "docs/human-waits.md" }, [fileRead(text)]);
  assert.ok(Buffer.byteLength(answer.text) <= DETAIL_BYTES, `${Buffer.byteLength(answer.text)} bytes`);
  const lines = answer.text.split("\n");
  const shown = Number(/lines 1-(\d+) of 3000/.exec(lines[0])?.[1]);
  assert.ok(shown > 1000 && shown < 3000, `${shown} lines shown`);
  assert.equal(lines.length, shown + 2, "the head, the lines, and the closing line");
  assert.equal(lines[shown], `line ${shown}`.padEnd(100, "."), "the last line shown is whole");
  assert.equal(lines.at(-1), `lines ${shown + 1}-3000 not shown: call again with lines: "${shown + 1}-"`);
  const rest = await call({ repo: "agent-org", path: "docs/human-waits.md", lines: `${shown + 1}-` }, [fileRead(text)]);
  assert.match(rest.text, new RegExp(`^a11ign/agent-org:docs/human-waits.md at the default branch \\(abcdef1\\): lines ${shown + 1}-3000 of 3000, `));
  assert.equal(rest.text.split("\n")[1], `line ${shown + 1}`.padEnd(100, "."));
});

test("A11-505: a line longer than the cap is never cut: the lines before it are answered, and asked for itself it is named with its size and the lines after it", async () => {
  const long = "x".repeat(DETAIL_BYTES + 10);
  const text = `first\n${long}\nthird\n`;
  const before = await call({ repo: "agent-org", path: "docs/human-waits.md" }, [fileRead(text)]);
  assert.equal(before.text, `a11ign/agent-org:docs/human-waits.md at the default branch (abcdef1): lines 1-1 of 3, ${Buffer.byteLength(text)} bytes\nfirst\nlines 2-3 not shown: call again with lines: "2-"`);
  const itself = await call({ repo: "agent-org", path: "docs/human-waits.md", lines: "2-" }, [fileRead(text)]);
  assert.equal(itself.isError, undefined);
  assert.equal(itself.text, `a11ign/agent-org:docs/human-waits.md at the default branch (abcdef1): line 2 of 3 is ${DETAIL_BYTES + 10} bytes, more than the ${DETAIL_BYTES} bytes one answer holds, so it is not shown: repo_file answers whole lines only\nlines 3-3 not shown: call again with lines: "3-"`);
  assert.ok(!itself.text.includes("xxx"), "no part of the long line is answered");
  const only = await call({ repo: "agent-org", path: "docs/human-waits.md", lines: "2" }, [fileRead(text)]);
  assert.equal(only.text.split("\n").length, 1, "the one line asked for, named, and nothing after it");
});

test("A11-505: a file answer stays within the cap however long the head line is", async () => {
  const path = `${"a".repeat(400)}/${"b".repeat(400)}.md`;
  const text = fileOf(3000, 100);
  const answer = await call({ repo: "agent-org", path }, [fileRead(text, { path })]);
  assert.ok(Buffer.byteLength(answer.text) <= DETAIL_BYTES, `${Buffer.byteLength(answer.text)} bytes`);
  assert.match(answer.text.split("\n").at(-1) ?? "", /^lines \d+-3000 not shown: call again with lines: "\d+-"$/);
});

test("A11-505: lines picks exactly the range asked, \"a\" is one line, and a range past the end is refused naming the line count", async () => {
  const text = fileOf(50);
  const range = await call({ repo: "agent-org", path: "docs/human-waits.md", lines: "10-20" }, [fileRead(text)]);
  assert.deepEqual(range.text.split("\n").slice(1), Array.from({ length: 11 }, (_, at) => `line ${at + 10}`));
  assert.match(range.text, /^[^\n]*: lines 10-20 of 50, /);
  const one = await call({ repo: "agent-org", path: "docs/human-waits.md", lines: "7" }, [fileRead(text)]);
  assert.deepEqual(one.text.split("\n").slice(1), ["line 7"]);
  const clipped = await call({ repo: "agent-org", path: "docs/human-waits.md", lines: "45-90" }, [fileRead(text)]);
  assert.match(clipped.text, /: lines 45-50 of 50, /);
  const past = await call({ repo: "agent-org", path: "docs/human-waits.md", lines: "51-" }, [fileRead(text)]);
  assert.deepEqual({ text: past.text, isError: past.isError }, { text: "refused: a11ign/agent-org:docs/human-waits.md at the default branch has 50 lines, so lines 51- is past its end", isError: true });
});

testEach("A11-505: a malformed lines is refused before anything is read", [{ name: "from 0", lines: "0-3" }, { name: "backwards", lines: "5-2" }, { name: "words", lines: "a-b" }, { name: "three parts", lines: "1-2-3" }],
  async ({ lines }) => {
    const answer = await call({ repo: "agent-org", path: "x", lines }, []);
    assert.deepEqual({ isError: answer.isError, calls: answer.calls }, { isError: true, calls: [] });
    assert.match(answer.text, /lines must be "a-b", "a-" or "a"/);
  });

test("A11-505: lines names a range from its first line, to the end, or one line", () => {
  assert.deepEqual(rangeOf("200-"), { first: 200, last: null });
  assert.deepEqual(rangeOf("7"), { first: 7, last: 7 });
  assert.equal(rangeOf(undefined), null);
});

test("A11-505: a folder answers its listing within 2 KB, and detail: true answers it as JSON", async () => {
  const entries = [{ name: "adr", path: "docs/adr", type: "dir" as const, size: 0 }, { name: "a.md", path: "docs/a.md", type: "file" as const, size: 12 }, { name: "l", path: "docs/l", type: "symlink" as const, size: 3 },
    { name: "s", path: "docs/s", type: "submodule" as const, size: 0 }];
  const listing: RepoPathRead = { repository: "a11ign/agent-org", path: "docs", ref: null, kind: "directory", entries };
  const concise = await call({ repo: "agent-org", path: "docs" }, [listing]);
  assert.equal(concise.text, "a11ign/agent-org:docs at the default branch: 4 entries\ndir  adr/\nfile a.md (12 bytes)\nlink l\nsub  s");
  const detail = await call({ repo: "agent-org", path: "docs", detail: true }, [listing]);
  assert.deepEqual(JSON.parse(detail.text), listing);
  const many: RepoPathRead = { ...listing, entries: Array.from({ length: 300 }, (_, at) => ({ name: `file-${at}.md`, path: `docs/file-${at}.md`, type: "file" as const, size: at })) };
  const cut = await call({ repo: "agent-org", path: "docs" }, [many]);
  assert.ok(Buffer.byteLength(cut.text) <= CONCISE_BYTES);
  assert.match(cut.text, /and \d+ more: call again with detail: true for all of them$/);
  const root = await call({ repo: "agent-org", path: "" }, [{ ...listing, path: "" }]);
  assert.match(root.text, /^a11ign\/agent-org:\/ at the default branch: 4 entries/);
});

test("A11-505: lines with a folder is refused", async () => {
  const listing: RepoPathRead = { repository: "a11ign/agent-org", path: "docs", ref: null, kind: "directory", entries: [] };
  const answer = await call({ repo: "agent-org", path: "docs", lines: "1-5" }, [listing]);
  assert.deepEqual({ text: answer.text, isError: answer.isError }, { text: "refused: lines reads a file's lines, and a11ign/agent-org:docs at the default branch is a folder: call again without lines", isError: true });
});

test("A11-505: a binary file and one over 10 MiB are named, never answered", async () => {
  const binary = await call({ repo: "lab", path: "logo.png" }, [{ repository: "a11ign/lab", path: "logo.png", ref: null, kind: "binary", sha: SHA, size: 2048 }]);
  assert.equal(binary.text, "a11ign/lab:logo.png at the default branch (abcdef1) is 2048 bytes that are not text: repo_file answers only a text file's lines");
  const huge = await call({ repo: "lab", path: "dump.sql" }, [{ repository: "a11ign/lab", path: "dump.sql", ref: null, kind: "too-large", sha: SHA, size: 20_000_000 }]);
  assert.equal(huge.text, "a11ign/lab:dump.sql at the default branch (abcdef1) is 20000000 bytes, over the 10485760 bytes repo_file reads: it cannot be read through repo_file");
});

test("A11-505: a repository outside the organisation is refused with the route's own sentence, and the code host is never asked", async () => {
  const answer = await call({ repo: "other-org/x", path: "README.md" }, []);
  assert.equal(answer.isError, true);
  assert.equal(answer.text, "other-org/x is outside the board's organisation: repo_file reads only repositories of a11ign");
  assert.deepEqual(answer.asked, []);
});

test("A11-505: an empty file says so", async () => {
  const answer = await call({ repo: "agent-org", path: "docs/human-waits.md" }, [fileRead("")]);
  assert.equal(answer.text, "a11ign/agent-org:docs/human-waits.md at the default branch (abcdef1): empty, 0 bytes");
});

test("A11-505: repo_file is a read of the open world, and needs repo and path", () => {
  const [tool] = repoFileTools({ board: fakeBoard({}) });
  assert.deepEqual(tool.annotations, { readOnlyHint: true, openWorldHint: true });
  assert.deepEqual((tool.inputSchema as { required: string[] }).required, ["repo", "path"]);
});
