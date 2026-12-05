---
"agent-org": minor
---

`agent-org mcp` reads a file of a repository the board works in (A11-505). `repo_file` takes a repository (`owner/name`, or its name alone), a path and an optional ref (the default branch when left out), and answers the file's lines verbatim under a head line naming where it was read and its blob, up to 200 KB, cut by whole lines with the `lines` (`"a-b"`, `"a-"` or `"a"`) that reads the rest; a folder answers its listing (`detail: true` as JSON); a binary file and a file over 10 MiB are named, not answered. It reads through the board's new `GET /api/repo-file`, which refuses a repository of any owner outside the board's organisation before the code host is asked, and the board's code host, as the workers' GitHub identity. Code host contract 4.5 adds the optional `readRepoPath`; a 4.4 plugin still loads, and `repo_file` then refuses by name. The ticket hook refuses the route to every run, and `repo_file` is in `OWN_TOOL_NAMES`.
