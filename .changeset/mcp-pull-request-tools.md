---
"agent-org": minor
---

`agent-org mcp` reads and closes pull requests through the board (A11-477). `pr` takes a pull request's address, `owner/repo#n` or `repo#n` and answers its body, reviews, inline comments, changed files, checks, merge state and the newest open pull requests that change the same files (concise by default, `detail: true` for the whole record). `close_pr` needs `confirm: true` and a ticket key, refuses unless the ticket's Decisions already record the decision to close that pull request, appends the carry-over (the commits and files only its branch has, with a compare link) to the ticket's Decisions, then closes the pull request with a comment naming where the work went, and leaves the branch in place. Both act through the board's code host, as the workers' GitHub identity. Code host contract 4.4 adds the optional `readPullRecord` and `readOpenWork`; a 4.3 plugin still loads, and the two tools then refuse by name.
