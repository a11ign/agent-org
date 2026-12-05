# agent-org

An AI agent organisation as a tool: rows, claims, the board, the merge queue and the wake gate, run against the repository it is installed in.

## Install

Install the newest release with one command. It uses no `sudo`:

```bash
curl -fsSL https://raw.githubusercontent.com/a11ign/agent-org/main/install.sh | bash
```

Then `agent-org onboard` sets the machine up. Each task has a short page of its own:

| page | what it covers |
|---|---|
| [Install](docs/guide/install.md) | the installer's prerequisites and what it changes, taking agent-org as a project's dependency, and what an install holds |
| [Onboard](docs/guide/onboard.md) | `agent-org onboard`, profiles, the host file, which project the tool serves, and which GitHub account each role calls as |
| [Services](docs/guide/services.md) | `start`, `stop`, `status` and `update`, auto-update, breaking releases, and restarts that leave the workers alone |
| [Ticket mode](docs/guide/ticket-mode.md) | the local board: picking, planning, the runs, review rounds, publishing, stacking |
| [Configuration](docs/guide/configuration.md) | the host file's keys, and turning a setting on safely |
| [Plugins](docs/guide/plugins.md) | the agent-org plugins behind each external concern, and `agent-org plugin` |
| [Other machines](docs/guide/other-machines.md) | showing another machine's instance on this board, over SSH or https |
| [Troubleshooting](docs/guide/troubleshooting.md) | `agent-org doctor`, the watchdog and the board's health |
| [Working on agent-org](docs/guide/development.md) | the TypeScript source and the board UI package (`ui/`) |

## Driving the board from an AI agent (MCP)

`agent-org mcp` is a stdio MCP server over this machine's board. It gives an agent short tools in place of `curl` against `/api/*`: `board_status`, `needs_attention` (session asks, Needs-you cards, crashed runs and what they hold, approved pull requests stuck out of the merge queue, a board that starts nothing it could, and pull requests that conflict or are red, each with the tool that acts on it), `ticket`, `search_tickets` (open tickets only, unless `state` is given: `state: "any"` includes closed ones, to check whether work was already done), `run_log`, `board_log` (`since`, an ISO time or `30m`, `2h`, `1d`, an hour when not given and at most 7 days back; `kind`, one of `fill`, `watchdog`, `reviewer`, `start` or `error`), which reads the instance's and the watchdog's own log lines, newest last, as the board reads them from the user journal (or, on macOS, the units' log files), so why the board starts nothing and the watchdog's restarts need no ssh, and `pane` (`key`, `lines` 1 to 200, default 40), which answers the end of a run's terminal pane, with its status and any prompt it shows, with leak-pattern matches redacted, and nothing answers the prompt; and the board's own actions: `answer_session_ask`, `queue`, `retry`, `respond`, `approve`, `stop`, `remove`, `pause` and `unpause`, and `add_decision`, which appends a person's decision to the ticket's Decisions through the board's tracker. The tracker's writes go through the board's tracker adapter too, never a tracker client of the server's, and each needs `confirm: true`: `file_ticket` (title, description, priority, parent) files a ticket in the parent's team, else `tickets.pick`'s, with the instance's ticket label (`tickets.providers.tracker.ticketLabel`); `comment` posts a comment; `set_state` moves a ticket to a state by name; and `link` records that one ticket `blocks` another, is `related` to it, or is a `duplicate` of it. Pull requests are read and closed through the board's code host, as the workers' GitHub identity: `pr` (an address, `owner/repo#n`, or `repo#n` for a repository the board works in) answers a pull request's body, reviews, inline comments, changed files, checks, merge state and the newest open pull requests that change the same files; `close_pr` (pull, ticket key, optional successor, `confirm: true`) closes one unmerged only when the ticket's Decisions already hold a line that names it and says to close it (record one with `add_decision`), and it writes the carry-over, the commits and files only its branch has with a compare link, into the ticket's Decisions BEFORE it closes the pull request with a comment naming where the work went. The branch is left in place. `arm` (pull, ticket key, `confirm: true`) asks the arm bot (the repository's `auto-arm.yml`) to arm an approved, green pull request that sits out of the merge queue, with auto-merge, or with the stack merge for a stacked one: it is refused, naming every unmet condition, unless the pull request is open, into the default branch, approved at its head or at an equal patch, green on its required checks and carries no `hold:` label; it records the decision in the ticket's Decisions first, then waits up to 90 s and says whether the pull request reached the merge queue. It never merges, and the arm bot re-reads everything itself. `repo_file` (repository, path, optional `ref`, optional `lines` such as `"200-"`) reads one file or folder of a repository of the board's organisation through the board's code host, at the default branch when no ref is given: a file answers its lines verbatim up to 200 KB, cut by whole lines with the `lines` that reads the rest, a folder its listing, and a repository of another owner is refused. `pair_code` makes a one-time code that pairs a browser with this board's page, and answers the code, how many minutes it lasts (10), and the address of the page it is for: the exposure's tailnet address for the page (such as `https://<name>:9443/`), or the page's loopback address on a board served only on loopback. It asks the board for that address first (`GET /api/page-address`) and then the page's service for the code (`POST /api/pair-code`, as `ticket:pair` does), and mints nothing when the board cannot name its page. Type the code only into that address: another board refuses it. `config` reads the host's settings by dotted path (`path`, such as `tickets.providers.tracker`), as the Settings page shows them, with secrets and key paths masked to whether they are set and whether the file exists, and says what puts each in force: a key read only when the board starts names `restart_board`. With `set` (any JSON value), `ticket` and `confirm: true` it sets one key of `host.json` through the Settings page's own writer: the old and new value are recorded in the ticket's Decisions first, the old file is kept as `host.json.bak`, the file keeps its mode, and a value the readers refuse writes nothing; without `confirm: true` a set is only a preview. `doctor` runs the host's `agent-org doctor` through the board, in a child of its own (up to five minutes), and answers its FAIL and WARN rows with their fixes. `restart_board` (`confirm: true`) restarts the instance service, and the page's when it runs, from the MCP server's own process, then waits up to 90 s for the board to answer again; it is refused while any run is starting or running, naming each, and leaves herdr and the workers' panes alone. Each answer is a few lines of at most about 2 KB; `detail: true` answers the full record as JSON of at most 200 KB. A record over that drops whole items (the oldest, or the least urgent) and says under `omitted` how many it dropped and how to read them. `board_status`'s detail leaves finished runs out unless `finished: true` asks for a page of 50 of them. `board_status` also says the host's health: its 1-minute load against its cores (and that the board starts nothing while the load is past them), each agent-org service's state (one that is not running listed first, in capitals), the deployed version against the newest release, and when auto-update last checked.

Add it from a laptop, over ssh, to the host the board runs on (here `agents-ts`):

```bash
claude mcp add agent-org -- ssh agents-ts agent-org mcp
```

It opens no port and keeps no state: it runs on the host, reads the instance's port from the host file and its key from the key file (mode 600), and calls the running instance's own API. **It acts with the person's key**, so it is a person's tool: it refuses to start in a ticket run, and the ticket hook refuses a run that tries to start it or call its tools. Register it as `agent-org`, as above: the hook refuses every tool of a server by that name. `stop`, `remove` and `pause` need `confirm: true`, and `remove` is refused while the ticket has an open pull request. A refusal is the board's own sentence.

## Releases

**A tag is the release.** `v<version>` on this repository, with a GitHub Release carrying the `CHANGELOG.md` entry, and nothing is published to a registry. **A tag is
never moved or deleted once a project can have pinned it**: a moved tag changes what a pinned project gets, so a mistake is fixed by the next version.

A release starts itself, on the merge that carries a changeset, and no pull request stands between the merge and the tag (a11ign/a11ign#3134, #3187); nobody dispatches anything:

1. A pull request that changes what a project gets carries a changeset (`pnpm run changeset add`). Merge it.
2. On that push to `main`, **release** waits for `gate` to have succeeded on that sha, then reads which changesets the last tag already consumed (the ones its commit deleted
   from its parent). If any other is pending it builds a **release commit** on top of the merge, carrying the last tag's version and `CHANGELOG.md` with `changeset version`
   run over the unreleased changesets, and pushes it as the tag `v<version>` with a Release carrying the changelog entry. The release commit is on no branch, so nothing is
   written to `main`, and nothing else is needed: no pull request per release, no token beyond the job's own. It refuses if `CHANGELOG.md` has no entry for the version or the
   remote's tags cannot be read, never forces the push, and holds `contents: write` and nothing else.
   **Two jobs follow the call and attach the board UI's build** (A11-191): `ui-build` (`contents: read`, runs the repository's code) finds the tag the push released (the `vX.Y.Z` tag whose commit has the pushed sha as its first parent, because the shared workflow reports no tag; a push that released nothing ends green), builds `ui/` at that tag and packs it, and `ui-attach` (`contents: write`, runs no repository code) uploads `agent-org-ui-<tag>.tar.gz` and then its `.sha256` to the Release, never replacing one. A re-run that finds both attached succeeds; one that finds only one fails and names it. The tag exists a few minutes before its UI build is attached, which is why an install or an update of a release in that window is refused and tries again.
3. **`main`'s `package.json` version and `CHANGELOG.md` lag the last tag**, and are left to: a project pins the tag's tree, which holds both, and the next version is computed
   from the tag. A later merge with no unreleased changeset cuts nothing, and the next one that carries a changeset is a different, later tag.

The tag is what reaches the running org: the host that runs the org runs the newest `vX.Y.Z` tag (`update-tool` checks it out), and `host.json`'s `toolVersion` pins one tag
instead, which is the whole of a rollback. A merge with a changeset is live about nine minutes after it lands (measured from the tag history on a11ign/a11ign#3443), and a merge
with no changeset is never tagged and so never live. A release therefore changes what a project's CI installs and what the running org does.

A project bumps its pin by editing the range in its `package.json` (`github:a11ign/agent-org#semver:^0.1.0`) in an ordinary dependency pull request and reading the
changelog it links. While the version is `0.x`, `^0.1.0` takes patches only, so a `minor` is the bump a project opts into.
