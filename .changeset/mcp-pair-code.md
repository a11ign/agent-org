---
"agent-org": minor
---

`agent-org mcp` makes a browser pairing code (A11-480). `pair_code` answers a one-time code, how many minutes it lasts, and the address of the board's page it is for, so the code is typed into the right board. The address is the exposure's tailnet address for the page (on the agents host, `https://<name>:9443/`), or the page's loopback address on a board served only on loopback. The tool asks the board for the address, then the page's own `POST /api/pair-code` for the code, the route `ticket:pair` calls. When the board cannot name its page, it mints no code and says why. `detail: true` answers `{ code, minutes, page, reach, expiresAt }`. New board route `GET /api/page-address`, refused to every run by the ticket hook with the page's `/api/pair-code`.
