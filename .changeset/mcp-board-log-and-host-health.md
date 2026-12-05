---
"agent-org": minor
---

`agent-org mcp` reads the board's own log and the host's health (A11-478). `board_log` takes `since` (an hour when not given, at most 7 days back) and a `kind` (`fill`, `watchdog`, `reviewer`, `start` or `error`) and answers the instance's and the watchdog's own log lines, newest last, which the board reads from the user journal under systemd and from the units' log files under launchd; why fill starts nothing and the watchdog's restarts no longer need ssh and `journalctl`. `board_status` adds four lines: the host's load against its cores, each agent-org service's state, the deployed version against the newest release, and when auto-update last checked. New board routes `GET /api/board-log` and `GET /api/host`, both read only and refused to every run by the ticket hook. The board now logs `start: <keys> started in <workspace>` when it opens a run.
