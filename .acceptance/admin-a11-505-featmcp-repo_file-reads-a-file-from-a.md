`agent-org mcp` gains `repo_file` (A11-505), so a file of a repository the board works in is read with no ssh, as the workers' GitHub identity.

- `repo_file(repo, path, ref?, lines?, detail?)` reads `GET /api/repo-file?repo=&path=[&ref=]` (`src/ticket-mode/repo-file-route.ts`), which resolves `repo` against the board's repositories (a bare name by the part after the slash, an `owner/name` whose owner owns one of them), refuses any other owner with 403 before the code host is asked, checks the path and ref, and reads through `CodeHost.readRepoPath` (contract 4.5).
- The GitHub plugin (`plugins/github/repo-file.ts`) makes one `gh api repos/<owner>/<name>/contents/<path>[?ref=<ref>]` GET (the ref in the query, never `-f`), decodes base64, GETs again raw for a file over 1 MB, names a file over 10 MiB or a binary one without answering it, and tells GitHub's 404 (`missing`) from a read it could not make (null, a 503).
- A file answers its lines verbatim within 200 KB, cut by whole lines with `lines: "<n>-"` to read the rest; `lines` picks a range; a folder answers its listing within 2 KB, or JSON with `detail: true`.
- The hook refuses the route to every run (`BOARD_REPO_FILE_ROUTE_REFUSAL`); `repo_file` is in `OWN_TOOL_NAMES`.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts plugins/github/repo-file.test.ts plugins/github/conformance.test.ts src/plugins/fakes/code-host.test.ts src/ticket-mode/repo-file-route.test.ts src/ticket-mode/hook-repo-file-route.test.ts src/mcp/repo-file-tool.test.ts src/mcp/server.test.ts src/ticket-mode/loop-load-routes.test.ts src/plugins/built-in.test.ts plugins/github/index.test.ts
```

Live check (After merge, by a person with their own board key once the release is installed): `repo_file {repo: "agent-org", path: "docs/human-waits.md"}` answers a head line `a11ign/agent-org:docs/human-waits.md at the default branch (<sha7>): lines 1-<n> of <n>, <size> bytes` and the file's lines below it. Quote it on A11-505.
