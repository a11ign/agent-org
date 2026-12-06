// @ts-check
/**
 * One file of a repository's newest workflow artifact, as the board reads a project's `board-reading` (contract 4.8, A11-548). Listed with `gh api repos/<repository>/actions/artifacts?name=<name>&per_page=5` and downloaded with
 * `gh run download <run id> --repo <repository> -n <name> -D <directory>` through the plugin's own `gh`, so this stays the one place a call to GitHub is made on ticket mode's behalf. The download goes to a directory of its own in
 * the machine's temporary directory, which is removed whether or not the file was read.
 *
 * ONLY A RUN OF THE REPOSITORY'S OWN DEFAULT BRANCH IS TRUSTED: a pull request's workflow can upload an artifact of the same name, and its text would be told to the chairman as the reading (and its period could shadow the real
 * one). The artifact's run must be on the default branch (`gh api repos/<repository>`'s `default_branch`) of the repository itself, not a fork's branch of the same name.
 *
 * NULL IS "NOTHING TO READ", NEVER AN ERROR: no unexpired artifact of that name, no such file in it, a refused `gh`, an answer that does not parse, and a file that is not a plain file under {@link MAX_FILE_BYTES} are all null. The
 * board treats a week with no artifact as no reading (the workflow's own red run is the signal), so the host does not tell the two apart.
 */
import { lstat, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AsyncGh } from "./gh.ts";

/** How many of the newest artifacts of the name are listed: the newest unexpired one is among the first few, since a project keeps few. */
export const ARTIFACTS_LISTED = 5;
/** The most bytes of a file that are read: a reading is at most a few thousand characters, so a file past this is not one. */
export const MAX_FILE_BYTES = 64 * 1024;
/** The names a download is asked for: one path segment of letters, digits, `.`, `_` and `-`, so a name cannot reach another path or another flag. */
const SAFE_NAME = /^[\w][\w.-]*$/;
const DIRECTORY_PREFIX = "agent-org-artifact-";

/** What this touches beside `gh`: a directory to download into, a file's read, and the removal of the directory. A test gives its own. */
export type ArtifactFiles = Readonly<{
  makeDirectory: () => Promise<string>;
  readFile: (path: string) => Promise<string | null>;
  removeDirectory: (path: string) => Promise<void>;
}>;

/** The real files: a directory under the machine's temporary directory, a plain file read whole when it is small, and the directory removed with what it holds. */
export const realArtifactFiles: ArtifactFiles = {
  makeDirectory: () => mkdtemp(join(tmpdir(), DIRECTORY_PREFIX)),
  readFile: async (path) => {
    const found = await lstat(path).catch(() => null);
    return found !== null && found.isFile() && found.size <= MAX_FILE_BYTES ? readFile(path, "utf8") : null;
  },
  removeDirectory: (path) => rm(path, { recursive: true, force: true }),
};

/** The artifact to read and the file in it: `repository` (`owner/name`) holds `artifactName`, and `fileName` is the file the board reads of it. */
export type ArtifactAsk = Readonly<{ repository: string; artifactName: string; fileName: string }>;

/** What a read answers: the file's text and when GitHub created the artifact it came from (an ISO time). */
export type ArtifactRead = Readonly<{ text: string; createdAt: string }>;

/** What a read is made with: the `gh` that lists and downloads, and the `files` the download goes to. */
type Seams = Readonly<{ gh: AsyncGh; files: ArtifactFiles }>;

/** The artifact to download: the `ask` it answers, the `newest` artifact of that name, and the `directory` it is downloaded into. */
type Download = Readonly<{ ask: ArtifactAsk; newest: Newest; directory: string }>;

/** The artifact the board reads: the run that made it, and when GitHub created it. */
type Newest = Readonly<{ runId: number; createdAt: string }>;

/** An unexpired artifact of the listing: its {@link Newest} facts, its creation time in ms, and the branch of its run, which is `sameRepository` when the run's head is the repository itself and not a fork. */
type Candidate = Newest & Readonly<{ at: number; branch: string; sameRepository: boolean }>;

/**
 * `ask`'s file of the newest unexpired artifact of its name, with the time that artifact was created, or null for "nothing to read". `gh` lists and downloads; `files` is where the download goes. A name that is not a plain path
 * segment is null without a call.
 */
export async function readArtifactFile(ask: ArtifactAsk, gh: AsyncGh, files: ArtifactFiles = realArtifactFiles): Promise<ArtifactRead | null> {
  if (!SAFE_NAME.test(ask.artifactName) || !SAFE_NAME.test(ask.fileName)) return null;
  const newest = await newestOf(ask, gh);
  return newest === null ? null : downloadAndRead({ ask, newest }, { gh, files });
}

/** The newest unexpired artifact of `ask` that a run of the default branch of the repository made, or null: `gh` lists the artifacts and, when some are unexpired, names the default branch. */
async function newestOf(ask: ArtifactAsk, gh: AsyncGh): Promise<Newest | null> {
  const candidates = await gh(artifactListArgs(ask.repository, ask.artifactName)).then(candidatesIn).catch(() => []);
  if (candidates.length === 0) return null;
  const branch = await gh(defaultBranchArgs(ask.repository)).then((text) => text.trim()).catch(() => "");
  return newestOnBranch(candidates, branch);
}

/** The `gh` arguments that read the default branch of `repository`. */
export const defaultBranchArgs = (repository: string): string[] => ["api", `repos/${repository}`, "--jq", ".default_branch"];

/** The `gh` arguments that list the newest artifacts named `artifactName` of `repository`. */
export const artifactListArgs = (repository: string, artifactName: string): string[] =>
  ["api", `repos/${repository}/actions/artifacts?name=${encodeURIComponent(artifactName)}&per_page=${ARTIFACTS_LISTED}`];

/** The `gh` arguments that download the `newest` artifact of `ask` into `directory`. */
export const artifactDownloadArgs = ({ ask, newest, directory }: Download): string[] =>
  ["run", "download", String(newest.runId), "--repo", ask.repository, "-n", ask.artifactName, "-D", directory];

/** Download the `newest` artifact of `ask` into a directory of its own, read the file, and remove the directory whether or not the file was read. The directory is made through `seams`; one that cannot be made is null. */
async function downloadAndRead({ ask, newest }: Readonly<{ ask: ArtifactAsk; newest: Newest }>, seams: Seams): Promise<ArtifactRead | null> {
  const directory = await seams.files.makeDirectory().catch(() => null);
  if (directory === null) return null;
  return readFrom({ ask, newest, directory }, seams).finally(() => seams.files.removeDirectory(directory).catch(() => undefined));
}

/** The file of `download` after `seams`' `gh` has downloaded the artifact, or null when the download is refused or the artifact holds no such file. */
async function readFrom(download: Download, seams: Seams): Promise<ArtifactRead | null> {
  try {
    await seams.gh(artifactDownloadArgs(download));
    return textOf(download, await seams.files.readFile(join(download.directory, download.ask.fileName)));
  } catch {
    return null;
  }
}

/** The read of a file whose `text` is held, dated from the `newest` artifact of the download; null for no text. */
const textOf = ({ newest }: Download, text: string | null): ArtifactRead | null => (text === null ? null : { text, createdAt: newest.createdAt });

/** The unexpired artifacts `text` lists, as `gh api` printed the listing: none when it is not a listing. */
function candidatesIn(text: string): Candidate[] {
  const listed: unknown = JSON.parse(text)?.artifacts;
  return Array.isArray(listed) ? listed.map(candidateOf).filter((candidate): candidate is Candidate => candidate !== null) : [];
}

/** The newest of `candidates` whose run is on `branch` of the repository itself, or null when `branch` is empty or none is. GitHub lists newest first, and the newest by time is taken regardless. */
function newestOnBranch(candidates: readonly Candidate[], branch: string): Newest | null {
  const trusted = candidates.filter((candidate) => branch !== "" && candidate.branch === branch && candidate.sameRepository);
  const found = [...trusted].sort((first, second) => second.at - first.at)[0];
  return found === undefined ? null : { runId: found.runId, createdAt: found.createdAt };
}

/** One `artifact` of GitHub's list as the board reads it, or null for one that has expired, or lacks the run that made it, its branch or its creation time. */
function candidateOf(artifact: unknown): Candidate | null {
  if (typeof artifact !== "object" || artifact === null) return null;
  const { expired, created_at: created, workflow_run: run } = artifact as Record<string, unknown>;
  const at = typeof created === "string" ? Date.parse(created) : Number.NaN;
  const found = typeof run === "object" && run !== null ? runOf(run as Record<string, unknown>) : null;
  return expired === false && found !== null && !Number.isNaN(at) ? { ...found, createdAt: created as string, at } : null;
}

/** The run, `fields` of an artifact's `workflow_run`, as its id, its branch and whether its head is the repository itself; null when it names no id or branch. */
function runOf(fields: Record<string, unknown>): Pick<Candidate, "runId" | "branch" | "sameRepository"> | null {
  const { id, head_branch: branch, repository_id: repositoryId, head_repository_id: headId } = fields;
  if (typeof id !== "number" || typeof branch !== "string") return null;
  return { runId: id, branch, sameRepository: typeof repositoryId === "number" && repositoryId === headId };
}
