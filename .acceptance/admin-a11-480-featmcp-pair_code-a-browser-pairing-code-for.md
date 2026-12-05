`agent-org mcp`'s `pair_code` makes a one-time code that pairs a browser with this board's page, and names the page it is for (A11-480). It makes two calls, both to the instance's own routes. First it reads the board's new `GET /api/page-address` (`src/ticket-mode/page-address-route.ts`). The board works the address out from its exposure, as it does the terminal's: the last of the exposure's origins for the page's tailnet port, followed by `/`, such as `https://<name>:9443/`. On a board served only on loopback it is `http://127.0.0.1:<uiPort>/`. When the exposure serves but cannot name the machine, the board answers no address, with why. Then the tool sends the page service's own `POST /api/pair-code` (`ticket:ui` on `uiPort`, the route `ticket:pair` calls) with the board key, through a second `BoardClient` (`readBoardClients()` → `{ board, page }`). With no address it mints nothing. The concise answer is the code, the address and the minutes, and that another board refuses the code. `detail: true` answers `{ code, minutes, page, reach, expiresAt }`. `pair_code` is in `OWN_TOOL_NAMES`, and the hook refuses both paths to every run (`BOARD_PAIR_ROUTE_REFUSAL`).

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/page-address-route.test.ts src/ticket-mode/hook-page-address-route.test.ts src/ticket-mode/hook-pane-route.test.ts src/ticket-mode/hook-board-log-routes.test.ts src/mcp/pair-tool.test.ts src/mcp/board-client.test.ts src/mcp/server.test.ts src/ticket-mode/loop-load-routes.test.ts src/ticket-mode/server.test.ts
```

Mutation (each was run, and each fails the named test):
- Drop `BOARD_PAIR_ROUTE_REFUSAL` from the hook's list: the four refusal cases of `hook-page-address-route.test.ts` fail.
- Drop the `address.page === null` guard in `pair-tool.ts`: `pair-tool.test.ts`'s "no code is minted" test fails.
- Drop `pageAddress` from `mcpDepsOf`: `server.test.ts`'s A11-480 test of `/api/page-address` fails.
- Make the page client use `settings.port`: `mcp/server.test.ts`'s A11-480 end-to-end test fails.
- Take the first origin in place of the last: both tailnet tests of `page-address-route.test.ts` and the board test fail.
- Take `pair_code` out of `OWN_TOOL_NAMES`: the "nor under another server's name" test fails.

Live check (the Done-when, after merge, by a verifier run once the release is installed): `pair_code` answers `https://<name>:9443/`. A `POST <that>/pair` with the code and that `Origin` answers 200 `{ "paired": true }` with a `Set-Cookie`. Quote both.
