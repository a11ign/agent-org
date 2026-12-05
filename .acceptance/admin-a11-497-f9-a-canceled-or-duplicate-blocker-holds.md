A canceled or duplicate blocker holds nothing (A11-497, step 1 of 3). `isDoneFor` in `board-view/pull-status-and-notes.ts` lets a blocker go once the tracker reads it completed, canceled or a duplicate (`waitEndsIn` in `board-view/waits-on.ts`, one set that `ticketWaitEnded` and `stillAhead` read too), so `waitsOn`, the queue's start gate, the Blocked status, the wait-cycle edges and the critical path drop it. `blockerWait`'s "a person decides" line is gone; `releasedNote` gives a queued card "Not waiting on <key>: it was canceled, so it will never finish" (or "marked a duplicate"). A worker's declared ticket wait reads a duplicate as failed and says "marked a duplicate"; the round-cap ticket wait ends on one ("was marked a duplicate"); the wait-state check treats it as over; and the round-cap brief leaves it out.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/queue.test.ts src/ticket-mode/board-view.test.ts src/ticket-mode/board-view/waits-on.test.ts src/ticket-mode/board-view/crashed-blockers.test.ts src/ticket-mode/board-view/critical-path.test.ts src/ticket-mode/board-view/wait-state.test.ts src/ticket-mode/wait-on/wait-read.test.ts src/ticket-mode/wait-on/wait-text.test.ts src/ticket-mode/wait-on/wait-verdict.test.ts src/ticket-mode/pool-cap.test.ts
```

Mutation: put back `if (blocker.state === "completed") return true;` in `isDoneFor` and "A11-497: a run whose only blocker is canceled starts" (`queue.test.ts`) and the flipped `board-view.test.ts` cases fail; drop `"duplicate"` from `WAIT_ENDS` and the `waits-on.test.ts` A11-497 case fails; drop `|| stateType === "duplicate"` in `wait-read.ts` and its duplicate line fails; drop the duplicate line of `endedBecause` in `pool-cap.ts` and the A11-343 case's duplicate pass fails.

Consumer-declaration: none -- no host file key changes.

Live check before merge: the real case, A11-457 queued behind A11-425 (Canceled), over an in-memory queue. Pass: A11-457 is the run `nextStarts` starts, its card says it is not waiting on A11-425, and it exits 0. On the base (`7b5db9633`) nothing starts and it exits 1.
```bash
TOOL="${TOOL:-$PWD}" node --input-type=module -e '
const { emptyQueue, nextStarts } = await import(`${process.env.TOOL}/src/ticket-mode/queue.ts`);
const { enqueue } = await import(`${process.env.TOOL}/src/ticket-mode/queue/queue-entries-and-outcomes.ts`);
const { recordBlockers } = await import(`${process.env.TOOL}/src/ticket-mode/queue/queue-transitions.ts`);
const notes = await import(`${process.env.TOOL}/src/ticket-mode/board-view/pull-status-and-notes.ts`);
const ticket = { key: "A11-457", title: "t", description: "", url: "", branch: "a11-457", status: "Todo", statusOrder: 0, team: "A11", project: null, priority: 0 };
let queue = { ...enqueue(emptyQueue(2), [ticket], { model: "opus", effort: "high" }, 1), paused: false };
queue = recordBlockers(queue, new Map([["A11-457", [{ key: "A11-425", state: "canceled", status: "Canceled" }]]]));
const started = nextStarts(queue, 0, 14).map((e) => e.ticket.key);
const card = notes.releasedNote?.(queue.entries[0]) ?? notes.waitNote(queue.entries[0], queue.entries);
console.log(`starts: ${JSON.stringify(started)}; card: ${card}`);
const ok = started.includes("A11-457") && card === "Not waiting on A11-425: it was canceled, so it will never finish";
console.log(ok ? "PASS" : "FAIL");
process.exit(ok ? 0 : 1);'
```
