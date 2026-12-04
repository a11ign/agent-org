import { timingOf, type RunEntry } from "../../src/runs/runs-model.ts";
import type { Stand } from "../fixtures.ts";
import { atFrozenTime, atTime, FROZEN_AT } from "./layout.ts";
import { responsiveStand } from "./responsive-stand.ts";

// A11-458: the captures draw the page at `FROZEN_AT`, so the stand's runs must count back from the clock the stand is made at, not from the real one. Made once at import they did, the Runs board
// drew "Started -10052 min ago", and the tablet capture changed width when that count gained a digit, ten thousand minutes after `FROZEN_AT`.

const MINUTE = 60_000;
/** How many minutes after `FROZEN_AT` the real clock is in the second stand: past the digit, as it was the morning `ui` went red on `main`. */
const MINUTES_PAST_THE_DIGIT = 10_001;
const LATER = FROZEN_AT + MINUTES_PAST_THE_DIGIT * MINUTE;

type Timed = Readonly<{ queuedAt?: number; startedAt?: number; finishedAt?: number }>;

/** Every run the stand answers, the queue's and the bell's, with each of its times as how long before `now` it was. */
function agesOf(stand: Stand, now: number): readonly Timed[] {
  const here = stand.instances?.here;
  const runs = [...((here?.queue?.entries ?? []) as readonly Timed[]), ...((here?.writer?.runs ?? []) as readonly Timed[])];
  const age = (at: number | undefined): number | undefined => (at === undefined ? undefined : now - at);
  return runs.map(({ queuedAt, startedAt, finishedAt }) => ({ queuedAt: age(queuedAt), startedAt: age(startedAt), finishedAt: age(finishedAt) }));
}

/** The timing lines the Runs board draws for the stand's queue at `now`. */
const timingsOf = (stand: Stand, now: number): readonly string[] =>
  ((stand.instances?.here?.queue?.entries ?? []) as unknown as readonly RunEntry[]).map((entry) => {
    const { timing, started } = timingOf(entry, now);
    return `${entry.ticket.key}: ${timing}; ${started ?? ""}`;
  });

describe("the responsive stand's times (A11-458)", () => {
  it("counts every run's times back from the clock the stand is made at, so two clocks make the same ages", () => {
    const frozen = atFrozenTime(() => responsiveStand());
    const later = atTime(LATER, () => responsiveStand());
    expect(agesOf(frozen, FROZEN_AT).length).toBeGreaterThan(0);
    expect(agesOf(later, LATER)).toEqual(agesOf(frozen, FROZEN_AT));
  });

  it("gives the Runs board's timing function, at the frozen clock, the ages the runs were named with: the planning run started 5 min ago, and no queued run's age is negative", () => {
    const timings = timingsOf(atFrozenTime(() => responsiveStand()), FROZEN_AT);
    expect(timings[0]).toBe("A11-184: Running 5m; Started 5 min ago");
    expect(timings.filter((line) => / -\d/.test(line))).toEqual([]);
  });
});
