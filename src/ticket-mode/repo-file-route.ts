// @ts-check
/**
 * A person's read of one file or directory of a repository through the board (A11-505): `GET /api/repo-file?repo=<repo>&path=<path>[&ref=<ref>]`.
 *
 * THE BOARD'S CODE HOST, NEVER A `gh` OF ITS OWN. `agent-org mcp`'s `repo_file` reads here, and the route reads through the enabled code host plugin (`CodeHost.readRepoPath`, contract 4.5), whose `gh` runs through the host's wrapper
 * as the workers' GitHub App: every read is the workers' identity, never a person's login.
 *
 * ONLY THE BOARD'S ORGANISATION. Before the code host is asked, `repo` is resolved against the board's repositories (`owner/name`): a bare name by the part after the slash, in any case, as `pullRefOf` resolves `repo#n`; an `owner/name`
 * whose owner owns one of the board's repositories. That set of owners is the board's organisation: any other owner is a 403, and a board that names no repositories reads none. The path and the ref are checked before the read too:
 * no `.` or `..` segment, no empty segment, no backslash and no control character.
 *
 * IT LIVES IN `MCP_ROUTES`, AND THE TICKET HOOK REFUSES IT TO EVERY RUN (`BOARD_REPO_FILE_ROUTE_REFUSAL`).
 */
import type { CodeHost } from "../plugins/contracts/code-host.ts";
import type { RepoPathRead } from "../plugins/contracts/code-host-repo-path.ts";

/** What the route reads through: the board's code host, and the repositories (`owner/name`) it works in. */
export type RepoFileRouteDeps = Readonly<{ codeHost: CodeHost; repositories: () => Promise<readonly string[]> }>;

/** A request as the route reads it: its method, its path, and its query. */
export type RepoFileRequest = Readonly<{ method: string; path: string; query: URLSearchParams }>;

type Answer = [number, unknown];
type Refusal = Readonly<{ status: 400 | 403; error: string }>;
/** What a read is asked for, once every part of the request is checked. */
type Asked = Readonly<{ repository: string; path: string; ref: string | undefined }>;

/** A repository's `owner/name`, each part as GitHub allows it. */
const OWNER_NAME = /^([\w.-]+)\/([\w.-]+)$/;
const BARE_NAME = /^[\w.-]+$/;
/** A ref: a branch, a tag or a commit, as the characters a ref of the board's repositories uses. */
const REF = /^[\w./-]+$/;
/** A character a path never holds: a backslash, or a control character. */
const BAD_PATH_CHARACTER = /[\\\u0000-\u001f\u007f]/;

const refuse = (status: number, error: string): Answer => [status, { error }];
/** Whether `part` of a repository's name is only dots (`.`, `..`), which a URL would read as a step up and out of the organisation. PURE. */
const isDots = (part: string): boolean => /^\.+$/.test(part);
const ownerOf = (repository: string): string => repository.slice(0, repository.indexOf("/")).toLowerCase();
const isRefusal = <T>(value: T | Refusal): value is Refusal => typeof value === "object" && value !== null && "status" in value;
const isError = <T>(value: T | Readonly<{ error: string }>): value is Readonly<{ error: string }> => typeof value === "object" && value !== null && "error" in value;
const whereOf = ({ repository, path, ref }: Asked): string => `${repository}:${path === "" ? "/" : path} at ${ref ?? "the default branch"}`;

/** `GET /api/repo-file`, as the request's `method` and `path` name it, with its `query`: one path of a repository the board works in, read through the code host `deps` names. Undefined for any other request. */
export async function repoFileRoute(deps: RepoFileRouteDeps, { method, path, query }: RepoFileRequest): Promise<Answer | undefined> {
  if (method !== "GET" || path !== "/api/repo-file") return undefined;
  const asked = askedOf(query, await deps.repositories());
  return isRefusal(asked) ? refuse(asked.status, asked.error) : readAsked(deps.codeHost, asked);
}

/** What the `query` asks to read, with its repository resolved against the board's `repositories`, or the refusal of its first part that is not one. PURE. */
export function askedOf(query: URLSearchParams, repositories: readonly string[]): Asked | Refusal {
  const named = repositoryOf(query.get("repo"), repositories);
  if (isRefusal(named)) return named;
  const path = pathOf(query.get("path"));
  if (isError(path)) return { status: 400, error: path.error };
  const ref = refOf(query.get("ref"));
  if (isError(ref)) return { status: 400, error: ref.error };
  return { repository: named.repository, path, ref };
}

/**
 * The read of what was `asked`, through `codeHost`: 400 for a host without `readRepoPath`, 404 for a path the host has none of, 503 for a read the host could not make, otherwise 200 with the read.
 */
async function readAsked(codeHost: CodeHost, asked: Asked): Promise<Answer> {
  if (codeHost.readRepoPath === undefined) return refuse(400, "this instance's code host cannot read a repository's files (its plugin does not implement readRepoPath, code host contract 4.5)");
  return answerOf(await codeHost.readRepoPath(asked.repository, asked.path, asked.ref), asked);
}

/** The route's answer to the code host's `read` of what was `asked`. PURE. */
function answerOf(read: RepoPathRead | null, asked: Asked): Answer {
  if (read === null) return refuse(503, `could not read ${whereOf(asked)} from the code host: it did not answer, or answered what could not be read`);
  if (read.kind === "missing") return refuse(404, `the code host has no ${whereOf(asked)}: the repository, the path or the ref does not exist, or the workers' GitHub identity cannot see it`);
  return [200, read];
}

/**
 * The repository `repo` names among the board's `repositories` (`owner/name`), or why it names none: a bare name matches by the part after the slash in any case, and must match exactly one; an `owner/name` is taken as it is when its
 * owner owns one of the board's repositories, and refused with 403 otherwise. PURE.
 */
export function repositoryOf(repo: unknown, repositories: readonly string[]): Readonly<{ repository: string }> | Refusal {
  const text = typeof repo === "string" ? repo.trim() : "";
  if (repositories.length === 0) return { status: 400, error: "the board names no repositories, so it reads no repository's files" };
  const full = OWNER_NAME.exec(text);
  if (full !== null && [full[1], full[2]].some(isDots)) return { status: 400, error: `repo must name an owner and a repository, not ${JSON.stringify(text.slice(0, 80))}` };
  if (full !== null) return ownedRepository(`${full[1]}/${full[2]}`, repositories);
  if (!BARE_NAME.test(text) || isDots(text)) return { status: 400, error: `repo must be a repository the board works in, as owner/name or name, not ${JSON.stringify(text.slice(0, 80))}` };
  const matches = repositories.filter((repository) => repository.slice(repository.indexOf("/") + 1).toLowerCase() === text.toLowerCase());
  if (matches.length === 1) return { repository: matches[0] };
  return { status: 400, error: matches.length === 0 ? `no repository of the board is named ${text} (the board's repositories are ${repositories.join(", ")}): name it as owner/name`
    : `${text} names ${matches.length} of the board's repositories (${matches.join(", ")}): name it as owner/name` };
}

/** The `named` repository (`owner/name`) when its owner owns one of `repositories`, in any case, spelled as the board spells it when it names it; a 403 naming the owners it reads otherwise. PURE. */
function ownedRepository(named: string, repositories: readonly string[]): Readonly<{ repository: string }> | Refusal {
  const owners = [...new Set(repositories.map(ownerOf))];
  if (!owners.includes(ownerOf(named))) return { status: 403, error: `${named} is outside the board's organisation: repo_file reads only repositories of ${owners.join(", ")}` };
  return { repository: repositories.find((repository) => repository.toLowerCase() === named.toLowerCase()) ?? named };
}

/** The path `path` names, a leading `/` and one trailing `/` dropped, and empty for the root, or why it is refused: a `.` or `..` segment, an empty segment, a backslash or a control character. PURE. */
export function pathOf(path: string | null): string | Readonly<{ error: string }> {
  const text = (path ?? "").replace(/^\/+/, "").replace(/\/$/, "");
  if (text === "") return "";
  if (BAD_PATH_CHARACTER.test(text)) return { error: "path must not hold a backslash or a control character" };
  if (text.split("/").some((segment) => segment === "" || segment === "." || segment === "..")) return { error: `path must name each folder once, with no empty, "." or ".." part: ${JSON.stringify(text.slice(0, 120))}` };
  return text;
}

/** The ref `ref` names, undefined when it is not given, or why it is refused: a character no ref of the board's uses, or a `..`. PURE. */
export function refOf(ref: string | null): string | undefined | Readonly<{ error: string }> {
  if (ref === null || ref === "") return undefined;
  if (!REF.test(ref) || ref.includes("..")) return { error: `ref must be a branch, a tag or a commit, such as main or v0.374.4, not ${JSON.stringify(ref.slice(0, 80))}` };
  return ref;
}
