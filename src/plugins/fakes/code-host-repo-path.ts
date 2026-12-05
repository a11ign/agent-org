// @ts-check
/**
 * The fake code host's read of one path of a repository (code host contract 4.5, A11-505).
 *
 * FOR TESTS. A test seeds what a path answers under `owner/name@ref:path` (`repoPathKey`; the ref is empty for the default branch, and the path empty for the root), and reads each call in `asked`. A path seeded `null` is one the host
 * cannot be asked about. A path given no answer is `missing`, as GitHub answers a 404: the fake holds only what a test gave it.
 */
import type { CodeHost } from "../contracts/code-host.ts";
import type { RepoPathRead } from "../contracts/code-host-repo-path.ts";

/** What the fake holds of repositories' paths (`answers`, by {@link repoPathKey}), and each read it was asked for, in order (`asked`): a test seeds the one and reads the other. */
export type FakeRepoPaths = { answers: Map<string, RepoPathRead | null>; asked: { repository: string; path: string; ref: string | undefined }[] };

/** The key the answer for `path` of `repository` at `ref` is seeded under: `owner/name@ref:path`, with an empty ref for the default branch. PURE. */
export const repoPathKey = (repository: string, path: string, ref?: string): string => `${repository}@${ref ?? ""}:${path}`;

/** The read of contract 4.5 over what a test seeded in `state`, each call recorded in `state.asked` and in the fake's `calls`. */
export function repoPathsOf(state: FakeRepoPaths, calls: string[]): Pick<CodeHost, "readRepoPath"> {
  return {
    async readRepoPath(repository, path, ref) {
      const key = repoPathKey(repository, path, ref);
      calls.push(`readRepoPath ${key}`);
      state.asked.push({ repository, path, ref });
      return state.answers.has(key) ? state.answers.get(key) ?? null : { repository, path, ref: ref ?? null, kind: "missing" };
    },
  };
}
