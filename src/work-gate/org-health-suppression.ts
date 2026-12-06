// ONE WAKE PER NEW SIGNAL CLASS OR SEVERITY CROSSING, THE SUPPRESSION LOGGED, THE REST IN A DIGEST THAT RIDES THE NEXT ORDER (a11ign/a11ign#4065, #4055 move 1b).
//
// BEFORE THIS, the gate woke `ceo` with cause `org-health` once per tick a detector fired, keyed on the signal's whole rendered subject, so a signal whose member list changed woke again: 255 wakes
// and about $150 over 2026-10-01..08 across 230 distinct causeKeys but only 18 CLASSES (`overdue` 110, `runner-behind-newest-release` 43, `order-deferred-too-long` 37). A suppression keyed on the whole
// key would have spared 20 of them; the cost is in classes that recur with a changing member list, so the decision is made per CLASS, and the table below is the one judgment call.
//
// WHAT IS KEPT, in `org-health-suppression.json` beside the other state entries: per (class, key) the last time the gate let it through; per class the distinct keys seen inside the window (the CHURN) and
// whether it is above its bound; and the digest being gathered. WHAT IS WRITTEN: every suppression as one line of `org-health-suppressed.ndjson` (class, key, count, time, why), and the digest as
// `org-health-digest.md`, which the board edition reads. NOTHING IS WRITTEN TO STDERR PER SUPPRESSION: `repeatingLinesTick` offers a line repeated every tick as a fault of its own.
//
// A SIGNAL WAKES `ceo` FOR THREE REASONS ONLY: its class is `page` and its (class, key) was not let through inside the window; its class is `digest` and its churn has just passed the bound (the SEVERITY
// CROSSING, once, and not again until the churn has fallen to the bound and passed it again); or its class is in no table (a new detector is loud, never silent -- and the test fails until it is declared).
// Only orders to `ceo` are touched: an order to a first reader (`product-manager`) is that session's work and is not a turn of `ceo`'s.
//
// A LEAF: it imports only the host's state-path helper, so `work-gate.ts` can import it. It NEVER THROWS -- an unreadable or unwritable state lets every order through (the old behaviour) and says so on stderr.
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stateEntryPath } from "../host-config.ts";
import { withoutKeys } from "../lib/without-keys.ts";

const HOUR_MS = 3_600_000;
/** How long a (class, key) that was let through is not let through again. */
export const WINDOW_MS = 6 * HOUR_MS;
/** How often a digest with content rides an order. A quiet hour has no content and costs nothing. */
export const DIGEST_EVERY_MS = HOUR_MS;
/** Distinct keys of one digest class inside the window above which it crosses to a wake. `overdue` had 98 distinct keys in 7 days (about 4 per window), so this fires on a storm and not on ordinary churn. */
export const CHURN_BOUND = 12;
/** The only session this module quiets. */
export const QUIETED_SESSION = "ceo";
/** `off` in this variable restores the old behaviour (every order wakes): the rollback a unit can set without a revert, and what a test of a DETECTOR through the gate's process sets so it reads the detector and not this filter. */
export const SWITCH_ENV = "A11IGN_ORG_HEALTH_SUPPRESSION";
const LOG_CAP_BYTES = 1_000_000;
const KEY_SHOWN_CHARS = 120;

const PAGE = Object.freeze({ severity: "page" });
const DIGEST = Object.freeze({ severity: "digest", bound: CHURN_BOUND });

/**
 * THE TABLE: every class an `org-health` order can carry (the `causeKey` text between `org-health/` and its first `@`, `/` or `:`), declared once.
 * `page` = a decision or an act today, rare, and missing it costs an idle org, a spent pool, a leaking fleet or a ruling not taken. `digest` = a list that has a first reader or an owner ordered by
 * name, where `ceo` reading it again adds a turn and not a decision. Measured on the trace store, 2026-10-01T08:40Z..10-08T08:40Z: the digest classes are 234 of 255 wakes, the page classes 21.
 */
export const ORG_HEALTH_CLASSES: Readonly<Record<string, { severity: "page"; } | { severity: "digest"; bound: number; }>> = Object.freeze({
  "no-merge-while-work-exists": PAGE,
  "red-pr-unattended": PAGE,
  "review-gated-unasked": PAGE, // agent-org#1538: a red PR whose checks ask for a review, with no reviewer ordered for two hours; PAGE because it is the one seat that clears it, not yet asked
  "ready-row-refused": PAGE,
  "primary-not-at-main": PAGE,
  "primary-milestone-idle": PAGE,
  "fleet-idle-while-work-waits": PAGE,
  "copies-drifted": PAGE,
  "team-access-drifted": PAGE,
  "repository-unread-past-sweep": PAGE, // agent-org#1418: a repository's whole read is older than the sweep promises, so its pull requests wait unseen; PAGE because nothing else says so
  "fleet-auto-off-refusing": PAGE,
  "release-run-failed": PAGE,
  "release-behind-main": PAGE,
  "fleet-build-mixed-over-4h": PAGE,
  "api-pool-low": PAGE,
  "node-cannot-strip": PAGE,
  "github-incident": PAGE,
  "pane-stopped-at-a-prompt": PAGE,
  "class-repeat": PAGE,
  "claim-refusal-storm": PAGE, // agent-org#889: more than 10 refusals in 15 minutes is no worker starting; PAGE because the storm blocks the worker that would fix it
  "hold-on-idle-row": PAGE, // #571: a hold the refusal could not stop; PAGE because each is one hold with a decision to take, and its key is stable per hold
  "ruling-not-taken": PAGE,
  "machinery-canary": PAGE, // a11ign#5100: a flag was turned OFF on a degraded signal and an incident filed; PAGE because each is one revert with a decision to take, and its key (`<flag>@<onAt>`) is stable per canary
  "session-pr-classed-outside": PAGE, // agent-org#1667: a same-repository pull request with a `session:` label classed OUTSIDE for ten minutes; PAGE because it is an identity defect that stalled two pull requests and woke nobody
  "suppression-expired": PAGE, // a11ign#5100: a held order released after 15 minutes; PAGE because the release must not be held again -- a suppression that fails open is delivered once, per held order
  "overdue": DIGEST,
  "runner-behind-newest-release": DIGEST,
  "order-deferred-too-long": DIGEST,
  "stale-wait": DIGEST,
  "stale-wait-order": DIGEST,
  "held-on-satisfied-order": DIGEST,
  "umbrella-edge-order": DIGEST,
  "scope-added-mid-row": DIGEST,
  "idle-with-open-rows": DIGEST,
  "row-shelved-against-the-pr-that-waits-on-it": DIGEST,
  "row-without-exactly-one-state": DIGEST,
  "wait-without-reason": DIGEST,
  "board-disagrees-with-reality": DIGEST,
  "tick-record-unwritten": DIGEST, // agent-org#1208: one line that rides the next order while a slow tick's record cannot be written; the tick retries by itself, so it is never a wake of its own
  "tick-wall-high": DIGEST, // agent-org#1208: the tick wall's p95 past the limit, named once a day with p50/p95 and the wakes per day; `ceo` reads the trend daily, so it rides the next order
  "flag-without-a-switch": DIGEST, // agent-org#1135: a list named once a day to its first reader, `product-manager`, who files each switch row; `ceo` reading it again adds a turn and not a decision
  "queue-entry-no-run": DIGEST, // agent-org#1195: the day's count of re-queues, and an incident for a repeat; `product-manager` reads it first and is not quieted, and a queue that stays stuck also pages `no-merge-while-work-exists`
  "queue-head-age": DIGEST, // agent-org#1195: the position-1 entry past ten minutes, one order per day and pull request; it rides the next order rather than waking `ceo`, because a queue that stays stuck also pages `no-merge-while-work-exists`
  "required-red-on-5xx": DIGEST, // agent-org#1218: the day's count of 5xx reruns is a measurement, never a page
  "manual-reruns": DIGEST, // agent-org#1218: a person's rerun of a 5xx the detector did not answer; read in the digest
});

type Suppression = { at: number, class: string, key: string, count: number, why: string };
type Pending = { class: string, key: string, count: number, lastAt: number };
type State = { delivered: Record<string, number>, counts: Record<string, number>, seen: Record<string, Record<string, number>>, crossed: Record<string, boolean>,
           pending: Record<string, Pending>, digestRodeAt: number | null };

export const emptyState = (): State => ({ delivered: {}, counts: {}, seen: {}, crossed: {}, pending: {}, digestRodeAt: null });

/** @returns is it an `org-health` order to the session this module quiets */
const isQuieted = (order: any): boolean => order?.cause === "org-health" && order?.session === QUIETED_SESSION && classAndKeyOf(order.causeKey) !== null;

/** @returns `null` for a causeKey that is not an `org-health` one */
export function classAndKeyOf(causeKey: string): { class: string; key: string; } | null {
  const rest = /\/org-health\/(.*)$/s.exec(String(causeKey))?.[1];
  if (rest === undefined) return null;
  const cut = rest.search(/[@/:]/);
  return cut === -1 ? { class: rest, key: "" } : { class: rest.slice(0, cut), key: normalisedKey(rest.slice(cut + 1)) };
}

/**
 * The subject set, normalised: ISO timestamps and hour buckets dropped (a pool's reset time is not another pool), the member list sorted, ids kept.
 */
export function normalisedKey(raw: string): string {
  const members = raw.replace(/\d{4}-\d{2}-\d{2}T[\d:.]*Z?/g, "").split(",").map((m) => m.replace(/[@/:]+$/, "")).filter((m) => m !== "");
  return members.sort().join(",");
}

/** @returns does a digest with content ride now */
const digestDue = (state: State, now: number): boolean => Object.keys(state.pending).length > 0 && (state.digestRodeAt === null || now - state.digestRodeAt >= DIGEST_EVERY_MS);

/**
 *  @returns the three entries, in the host's state directory
 */
export const suppressionPaths = (dir: string): { state: string; log: string; digest: string; } => ({ state: join(dir, "org-health-suppression.json"), log: join(dir, "org-health-suppressed.ndjson"), digest: join(dir, "org-health-digest.md") });

/**
 * THE TICK'S ONE CALL: quiet the `org-health` orders to `ceo`, ride the digest on the first order `ceo` still receives, and write what was kept. Returns the orders to deliver.
 * NEVER THROWS: on any failure the orders come back unchanged and the failure is said on stderr (a state that cannot be written is a fault the tick should repeat, not hide).
 */
export function quietOrgHealth(orders: any[], { now = Date.now(), dir = stateEntryPath(""), log = (line) => process.stderr.write(line), env = process.env }: { now?: number; dir?: string; log?: (line: string) => void; env?: Record<string, string | undefined>; } = {}): any[] {
  if (env[SWITCH_ENV] === "off") return orders;
  try {
    const paths = suppressionPaths(dir);
    const applied = applySuppression(readState(paths.state, log), orders, now);
    const ridden = ridingDigest(applied.state, applied.delivered, now, { log: paths.log });
    persist(paths, ridden.state, { suppressed: applied.suppressed, digest: ridden.digest, now });
    return ridden.orders;
  } catch (err) {
    log(`org-health-suppression: could not run (${String((err as any)?.message ?? err).split("\n")[0]}) -- every order is delivered this tick.\n`);
    return orders;
  }
}

function persist(paths: { state: string; log: string; digest: string; }, state: State, { suppressed, digest, now }: { suppressed: Suppression[]; digest: string | null; now: number; }) {
  mkdirSync(dirname(paths.state), { recursive: true });
  if (suppressed.length > 0) {
    appendFileSync(paths.log, suppressed.map((s) => JSON.stringify({ ...s, at: new Date(s.at).toISOString() })).join("\n") + "\n");
    capLog(paths.log);
  }
  const text = digest ?? digestText(state, now, { log: paths.log });
  if (text !== null) writeFileSync(paths.digest, `${text}\n`);
  writeFileSync(`${paths.state}.tmp`, JSON.stringify(state));
  renameSync(`${paths.state}.tmp`, paths.state);
}

/**
 * THE DIGEST: classes, keys and counts with a pointer to the log, never pasted content. `null` for a quiet window (nothing suppressed since the last one), which is no digest and no wake.
 */
export function digestText(state: State, now: number, where: { log: string; }): string | null {
  const entries = Object.values(state.pending);
  if (entries.length === 0) return null;
  const byClass: Map<string, Pending[]> = new Map();
  for (const e of entries) byClass.set(e.class, [...(byClass.get(e.class) ?? []), e]);
  const lines = [...byClass].sort(([a], [b]) => a.localeCompare(b)).map(([cls, es]) => {
    const latest = es.reduce((a, b) => (b.lastAt > a.lastAt ? b : a));
    const shown = latest.key.length > KEY_SHOWN_CHARS ? `${latest.key.slice(0, KEY_SHOWN_CHARS)}...` : latest.key;
    return `- \`${cls}\` (${ORG_HEALTH_CLASSES[cls]?.severity ?? "page"}): ${es.reduce((n, e) => n + e.count, 0)} ticks suppressed over ${es.length} key(s); newest \`${shown || "(whole class)"}\` at ${new Date(latest.lastAt).toISOString()}`;
  });
  return `ORG-HEALTH DIGEST (${new Date(now).toISOString()}): signals that did NOT wake you since the last one. Each line is a class, its suppressed ticks and its newest key; the full lines (class, key, count, time, why) are in \`${where.log}\`.\n${lines.join("\n")}`;
}

/** The log keeps its newest half when it passes the cap, so a standing signal cannot fill the disk. */
function capLog(path: string) {
  if (statSync(path).size <= LOG_CAP_BYTES) return;
  const lines = readFileSync(path, "utf8").split("\n").filter((line) => line !== "");
  writeFileSync(path, `${lines.slice(Math.floor(lines.length / 2)).join("\n")}\n`);
}

/** @returns an unreadable file is an empty state, SAID: the next tick writes a fresh one */
function readState(path: string, log: (line: string) => void): State {
  let text;
  try { text = readFileSync(path, "utf8"); } catch (err) {
    if ((err as any)?.code === "ENOENT") return emptyState();
    log(`org-health-suppression: cannot read ${path} (${String((err as any)?.message).split("\n")[0]}) -- starting empty.\n`);
    return emptyState();
  }
  try { return { ...emptyState(), ...JSON.parse(text) }; } catch (err) {
    log(`org-health-suppression: ${path} is not JSON (${String((err as any)?.message).split("\n")[0]}) -- starting empty.\n`);
    return emptyState();
  }
}

/**
 * Append the digest to the FIRST order `ceo` receives, for any reason, when one is due; the gathered digest is then spent. With no order for `ceo` it is kept for the next that comes.
 * `state` is not changed: the state the ride leaves is returned.
 *
 * @returns `digest` is the text that rode (or `null`)
 */
export function ridingDigest(state: State, orders: any[], now: number, where: { log: string; }): { orders: any[]; digest: string | null; state: State; } {
  const at = orders.findIndex((o) => o?.session === QUIETED_SESSION);
  const text = digestText(state, now, where);
  if (at === -1 || text === null || !digestDue(state, now)) return { orders, digest: null, state };
  return { orders: orders.map((o, i) => (i === at ? { ...o, prompt: `${o.prompt}\n\n${text}\n` } : o)), digest: text, state: { ...state, pending: {}, digestRodeAt: now } };
}

/**
 * THE DECISION FOR EVERY ORDER OF ONE TICK, from `before`, which is not changed: the state the tick leaves is returned. Pure: no file is touched here.
 *
 * @returns every order that is not an `org-health` order to `ceo` is delivered, untouched
 */
export function applySuppression(before: State, orders: any[], now: number): { delivered: any[]; suppressed: Suppression[]; state: State; } {
  const delivered = [], suppressed = [];
  let state = withoutFallenClasses(before, now); // BEFORE the decisions: a class that fell to its bound while no tick saw it may cross again on this one
  for (const order of orders) {
    const id = isQuieted(order) ? classAndKeyOf(order.causeKey) : null;
    if (id === null) { delivered.push(order); continue; }
    const ck = `${id.class}\t${id.key}`;
    const decided = decide(sighted(state, id.class, id.key, now), id, now);
    if (decided.verdict === "deliver") {
      delivered.push(order);
      state = { ...decided.state, delivered: withEntry(decided.state.delivered, ck, now), counts: withEntry(decided.state.counts, ck, 0) };
      continue;
    }
    const count = (decided.state.counts[ck] ?? 0) + 1;
    state = { ...decided.state, counts: withEntry(decided.state.counts, ck, count), pending: withEntry(decided.state.pending, ck, { class: id.class, key: id.key, count, lastAt: now }) };
    suppressed.push({ at: now, class: id.class, key: id.key, count, why: decided.verdict.why });
  }
  return { delivered, suppressed, state };
}

/**
 * `record` with `key` set to `value`; `record` is not changed. A field of a corrupt state file that is not an object (`"counts": null`) THROWS, so the
 * tick fails open as it always has (every order delivered, "could not run" said, nothing written) instead of writing a repaired state over it.
 */
function withEntry<T>(record: Record<string, T>, key: string, value: T): Record<string, T> {
  if (record === null || typeof record !== "object") throw new TypeError(`a field of the state is not an object, so \`${key}\` cannot be set in it`);
  return { ...record, [key]: value };
}

/** A class that has fallen back to its bound (or was not seen at all) may cross again. `state` is not changed. PURE. */
function withoutFallenClasses(state: State, now: number): State {
  const digestClasses = [...new Set([...Object.keys(state.seen), ...Object.keys(state.crossed)])].flatMap((cls) => {
    const rule = ORG_HEALTH_CLASSES[cls];
    return rule?.severity === "digest" ? [{ cls, bound: rule.bound }] : [];
  });
  return digestClasses.reduce((next, { cls, bound }) => withFallenUncrossed(withinWindow(next, cls, now), cls, bound), state);
}

/** `state` with `cls` no longer crossed when its window has fallen to `bound`. `state` is not changed. PURE. */
function withFallenUncrossed(state: State, cls: string, bound: number): State {
  return churnOf(state, cls) <= bound ? { ...state, crossed: withoutKeys(state.crossed, cls) } : state;
}

/** `state` with the keys of `cls` seen outside the window dropped, and `cls` itself when none is left. `state` is not changed. PURE. */
function withinWindow(state: State, cls: string, now: number): State {
  const kept = Object.fromEntries(Object.entries(state.seen[cls] ?? {}).filter(([, at]) => now - at < WINDOW_MS));
  return { ...state, seen: Object.keys(kept).length === 0 ? withoutKeys(state.seen, cls) : { ...state.seen, [cls]: kept } };
}

/** @returns the distinct keys of `cls` in `state`'s window */
function churnOf(state: State, cls: string): number {
  return Object.keys(state.seen[cls] ?? {}).length;
}

/** `state` with `key` of `cls` seen at `now`. `state` is not changed. PURE. */
function sighted(state: State, cls: string, key: string, now: number): State {
  return { ...state, seen: { ...state.seen, [cls]: { ...state.seen[cls], [key]: now } } };
}

/**
 *    @returns the decision for one order, and the state it leaves: a digest class's window is pruned, and a crossing is marked. `state` is not changed.
 */
function decide(state: State, { class: cls, key }: { class: string; key: string; }, now: number): { verdict: "deliver" | { why: string; }; state: State; } {
  const rule = ORG_HEALTH_CLASSES[cls] ?? PAGE;
  const ck = `${cls}\t${key}`;
  if (rule.severity === "digest") {
    const pruned = withinWindow(state, cls, now);
    const crossing = churnOf(pruned, cls) > (rule.bound as number) && !pruned.crossed[cls];
    if (!crossing) return { verdict: { why: pruned.crossed[cls] ? "digest class, already crossed" : "digest class" }, state: pruned };
    return { verdict: "deliver", state: { ...pruned, crossed: { ...pruned.crossed, [cls]: true } } };
  }
  const last = state.delivered[ck];
  return { verdict: last !== undefined && now - last < WINDOW_MS ? { why: "inside the window" } : "deliver", state };
}
