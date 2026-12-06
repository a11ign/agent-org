import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCodeHost } from "./code-host.ts";
import { artifactDownloadArgs, artifactListArgs, defaultBranchArgs, MAX_FILE_BYTES, readArtifactFile, realArtifactFiles, type ArtifactFiles } from "./artifacts.ts";
import type { AsyncGh } from "./gh.ts";
import { fakePluginDeps } from "../../src/plugins/fakes/deps.ts";

const REPOSITORY = "a11ign/a11ign";
const ASK = { repository: REPOSITORY, artifactName: "board-reading", fileName: "reading.json" } as const;

/** The artifact of run `runId`, created at `createdAt`, as `gh api repos/<repo>/actions/artifacts` prints it, the fields the reader ignores included; `over` changes its fields (an `expired` one, say). */
const artifact = (runId: number, createdAt: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: runId * 10, name: "board-reading", size_in_bytes: 412, expired: false, created_at: createdAt, expires_at: "2027-01-10T08:00:00Z", workflow_run: { id: runId, head_branch: "main", repository_id: 70, head_repository_id: 70 }, ...over,
});
const EXPIRED = { expired: true };
/** The artifact of run `runId` made on `branch` of the repository itself, and (`fromFork`) one made on a fork's branch of the default branch's name. */
const onBranch = (runId: number, branch: string): Record<string, unknown> => artifact(runId, "2026-12-14T08:00:00Z", { workflow_run: { id: runId, head_branch: branch, repository_id: 70, head_repository_id: 70 } });
const fromFork = (runId: number): Record<string, unknown> => artifact(runId, "2026-12-14T08:00:00Z", { workflow_run: { id: runId, head_branch: "main", repository_id: 70, head_repository_id: 99 } });
const listing = (...artifacts: Record<string, unknown>[]): string => JSON.stringify({ total_count: artifacts.length, artifacts });

/** With `branch` as the answer to the default-branch read, the artifact is not read and nothing is downloaded. */
async function assertUnreadWhenBranchIs(branch: string): Promise<void> {
  const { gh, calls } = recordingGh(listing(artifact(100, "2026-11-30T08:00:00Z")), "ok", branch);
  assert.equal(await readArtifactFile(ASK, gh, memoryFiles()), null, JSON.stringify(branch));
  assert.equal(calls.some((call) => call[0] === "run"), false);
}

/** A stand-in for the files: the directory a download goes to, what the download put there (`held`, by path), and whether the directory was removed. */
function memoryFiles(held: Record<string, string> = {}): ArtifactFiles & { made: string[]; removed: string[]; read: string[] } {
  const made: string[] = [];
  const removed: string[] = [];
  const read: string[] = [];
  return {
    made, removed, read,
    makeDirectory: async () => { made.push("/scratch/artifact-1"); return "/scratch/artifact-1"; },
    readFile: async (path) => { read.push(path); return held[path] ?? null; },
    removeDirectory: async (path) => { removed.push(path); },
  };
}

/** Reading with `files`, when the listing is `answer`, answers null with only the listing asked for. */
async function assertOnlyListed(answer: string, files: ArtifactFiles): Promise<void> {
  const { gh, calls } = recordingGh(answer);
  assert.equal(await readArtifactFile(ASK, gh, files), null);
  assert.equal(calls.length, 1, "only the listing was asked for");
}

/** A `gh` that answers `list` for the listing and `branch` for the default branch, records every call and, on a download, succeeds or refuses as `download` says. */
function recordingGh(list: string | Error, download: "ok" | Error = "ok", branch = "main\n"): { gh: AsyncGh; calls: string[][] } {
  const calls: string[][] = [];
  const gh: AsyncGh = async (args) => {
    calls.push(args);
    if (args.includes("--jq")) return branch;
    const answer = args[0] === "api" ? list : download === "ok" ? "" : download;
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { gh, calls };
}

test("A11-548: the newest unexpired artifact of the name is downloaded by its run and the file in it is read, with the time the artifact was created", async () => {
  const files = memoryFiles({ "/scratch/artifact-1/reading.json": "{\"schema\":1}" });
  const { gh, calls } = recordingGh(listing(artifact(200, "2026-12-07T08:00:00Z"), artifact(100, "2026-11-30T08:00:00Z")));
  assert.deepEqual(await readArtifactFile(ASK, gh, files), { text: "{\"schema\":1}", createdAt: "2026-12-07T08:00:00Z" });
  assert.deepEqual(calls, [artifactListArgs(REPOSITORY, "board-reading"), defaultBranchArgs(REPOSITORY), artifactDownloadArgs({ ask: ASK, newest: { runId: 200, createdAt: "2026-12-07T08:00:00Z" }, directory: "/scratch/artifact-1" })]);
  assert.deepEqual(calls[0], ["api", "repos/a11ign/a11ign/actions/artifacts?name=board-reading&per_page=5"]);
  assert.deepEqual(calls[2], ["run", "download", "200", "--repo", REPOSITORY, "-n", "board-reading", "-D", "/scratch/artifact-1"]);
  assert.deepEqual(files.read, ["/scratch/artifact-1/reading.json"]);
});

test("A11-548: an expired artifact is skipped, and the newest by time is taken even when GitHub lists it later", async () => {
  const files = memoryFiles({ "/scratch/artifact-1/reading.json": "{}" });
  const { gh, calls } = recordingGh(listing(artifact(300, "2026-12-14T08:00:00Z", EXPIRED), artifact(100, "2026-11-30T08:00:00Z"), artifact(200, "2026-12-07T08:00:00Z")));
  assert.equal((await readArtifactFile(ASK, gh, files))?.createdAt, "2026-12-07T08:00:00Z");
  assert.equal(calls[2][2], "200", "the expired artifact's run is not downloaded");
});

test("A11-548: only a run of the default branch of the repository itself is trusted: a pull request's, another branch's and a fork's artifact of the name are not read", async () => {
  const files = memoryFiles({ "/scratch/artifact-1/reading.json": "{}" });
  const { gh, calls } = recordingGh(listing(onBranch(900, "admin/a-pull-request"), fromFork(901), artifact(100, "2026-11-30T08:00:00Z")));
  assert.equal((await readArtifactFile(ASK, gh, files))?.createdAt, "2026-11-30T08:00:00Z", "the older default-branch artifact is the reading, not the newer ones");
  assert.equal(calls.find((call) => call[0] === "run")?.[2], "100");
  const onlyUntrusted = recordingGh(listing(onBranch(900, "admin/a-pull-request"), fromFork(901)));
  assert.equal(await readArtifactFile(ASK, onlyUntrusted.gh, memoryFiles()), null);
  assert.equal(onlyUntrusted.calls.some((call) => call[0] === "run"), false, "nothing was downloaded");
});

test("A11-548: a default branch that cannot be read is null, and nothing is downloaded", async () => {
  for (const branch of ["", "\n", "trunk\n"]) await assertUnreadWhenBranchIs(branch);
});

test("A11-548: with no unexpired artifact, nothing is downloaded and the answer is null", async () => {
  const files = memoryFiles();
  for (const none of [listing(), listing(artifact(300, "2026-12-14T08:00:00Z", EXPIRED))]) await assertOnlyListed(none, files);
  assert.deepEqual(files.made, [], "no directory was made");
});

test("A11-548: a refused listing, a listing that does not parse and one with no artifact list are null, never an error", async () => {
  const files = memoryFiles();
  assert.equal(await readArtifactFile(ASK, recordingGh(new Error("HTTP 404: Not Found")).gh, files), null);
  assert.equal(await readArtifactFile(ASK, recordingGh("not json").gh, files), null);
  assert.equal(await readArtifactFile(ASK, recordingGh(JSON.stringify({ message: "Not Found" })).gh, files), null);
  assert.equal(await readArtifactFile(ASK, recordingGh(listing({ ...artifact(1, "2026-12-07T08:00:00Z"), workflow_run: null })).gh, files), null, "an artifact with no run is not one to download");
  assert.equal(await readArtifactFile(ASK, recordingGh(listing(artifact(1, "2026-12-07T08:00:00Z", { workflow_run: { id: 1 } }))).gh, files), null, "nor is one whose run names no branch");
  assert.equal(await readArtifactFile(ASK, recordingGh(listing({ ...artifact(1, "not a time") })).gh, files), null);
});

test("A11-548: a refused download and a file the artifact does not hold are null, and the directory is removed either way", async () => {
  const refused = memoryFiles();
  assert.equal(await readArtifactFile(ASK, recordingGh(listing(artifact(1, "2026-12-07T08:00:00Z")), new Error("no artifact matches")).gh, refused), null);
  assert.deepEqual(refused.removed, ["/scratch/artifact-1"]);
  const missing = memoryFiles({ "/scratch/artifact-1/other.json": "{}" });
  assert.equal(await readArtifactFile(ASK, recordingGh(listing(artifact(1, "2026-12-07T08:00:00Z"))).gh, missing), null);
  assert.deepEqual(missing.removed, ["/scratch/artifact-1"]);
  const read = memoryFiles({ "/scratch/artifact-1/reading.json": "{}" });
  await readArtifactFile(ASK, recordingGh(listing(artifact(1, "2026-12-07T08:00:00Z"))).gh, read);
  assert.deepEqual(read.removed, ["/scratch/artifact-1"], "a file that was read leaves no directory behind");
});

test("A11-548: a name that is not a plain path segment is null without a call", async () => {
  const { gh, calls } = recordingGh(listing(artifact(1, "2026-12-07T08:00:00Z")));
  for (const ask of [{ ...ASK, fileName: "../reading.json" }, { ...ASK, fileName: "a/b.json" }, { ...ASK, artifactName: "--repo" }, { ...ASK, artifactName: "x&per_page=1" }, { ...ASK, fileName: "" }]) assert.equal(await readArtifactFile(ask, gh, memoryFiles()), null);
  assert.deepEqual(calls, []);
});

test("A11-548: the real files read a small plain file, and nothing else, and remove what they made", async () => {
  const directory = await realArtifactFiles.makeDirectory();
  await writeFile(join(directory, "reading.json"), "{\"schema\":1}");
  await writeFile(join(directory, "big.json"), "x".repeat(MAX_FILE_BYTES + 1));
  assert.equal(await realArtifactFiles.readFile(join(directory, "reading.json")), "{\"schema\":1}");
  assert.equal(await realArtifactFiles.readFile(join(directory, "big.json")), null, "a file over the cut is not read");
  assert.equal(await realArtifactFiles.readFile(join(directory, "absent.json")), null);
  assert.equal(await realArtifactFiles.readFile(directory), null, "a directory is not a file");
  await realArtifactFiles.removeDirectory(directory);
  assert.deepEqual((await readdir(tmpdir())).filter((name) => directory.endsWith(name)), []);
});

test("A11-548: the GitHub code host answers readArtifactFile through its gh, and a failing gh is null", async () => {
  const calls: string[][] = [];
  const host = createCodeHost(fakePluginDeps({
    execAsync: async (_program, args) => {
      calls.push([...args]);
      if (args.includes("--jq")) return { status: 0, stdout: "main\n", stderr: "" };
      if (args[0] === "api") return { status: 0, stdout: listing(artifact(7, "2026-12-07T08:00:00Z")), stderr: "" };
      await writeFile(join(args[args.indexOf("-D") + 1], "reading.json"), "{\"schema\":1}");
      return { status: 0, stdout: "", stderr: "" };
    },
  }));
  assert.deepEqual(await host.readArtifactFile?.(REPOSITORY, "board-reading", "reading.json"), { text: "{\"schema\":1}", createdAt: "2026-12-07T08:00:00Z" });
  assert.equal(calls.length, 3);
  const failing = createCodeHost(fakePluginDeps({ execAsync: async () => ({ status: 1, stdout: "", stderr: "HTTP 404" }) }));
  assert.equal(await failing.readArtifactFile?.(REPOSITORY, "board-reading", "reading.json"), null);
});
