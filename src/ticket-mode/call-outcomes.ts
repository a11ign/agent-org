// @ts-check
// module: how many calls the board made to Linear, to GitHub and to herdr in the last hour, and how many failed (A11-363, A11-436) -- the figure `/api/health` calls failures per 100 calls, by service and in total
//
// THE CALLS ARE COUNTED WHERE THEY LEAVE THE PROCESS, not where they are written: the TRACKER plugin's calls are counted as the `linear` figure, and the CODE HOST's `gh` calls that its
// loop runners make as the `github` figure, by the outside client the loader hands each (`depsFor` in `src/plugins/loader.ts`, `outside-client.ts`: a call is counted once however often it is tried, as failed only when it failed for good, and each retry is
// only observed: A11-345, A11-436); `realExec` and `realExecAsync` count every other `gh` program (`countProgram`, by the client's one rule), and the `fetch` core hands every plugin counts each request to
// `api.github.com` (which the GitHub plugin never calls today). The pool's herdr calls go through the same client as the `herdr` figure (`pool-herdr.ts`, A11-436 step 3), and every other `herdr` program,
// synchronous or not, is counted by `countProgram` as a `gh` is.
// Core names no tracker's address (`src/plugins/boundary.test.ts`): the figure is the tracker's, whichever plugin that is. Nothing at a call site changes, and a call that no seam sees is not counted.
//
// A FAILURE IS A CALL THAT DID NOT REACH THE SERVICE, OR THE SERVICE FAILED IT: a `fetch` that threw (a reset socket, a timeout), a 429 or a 5xx; a `gh` that could not start, was cut at its limit, or exited non-zero
// with stderr that names the network or the service failing (`HTTP 502`, `connection reset`, `timeout`), as `programKindOf` in `outside-client.ts` reads it. A `gh` exits non-zero for plenty the service answered (`gh pr checks` while checks are pending, a 404), and
// those are not a sick board. Each thread counts its own calls; the board thread's are the figure.
import { rollingCount, type RollingCount } from "./rolling-count.ts";

export type CallService = "linear" | "github" | "herdr";
export const CALL_SERVICES: readonly CallService[] = ["linear", "github", "herdr"];
/** How far back the figure looks, in ms. */
export const CALL_WINDOW_MS = 3_600_000;

/** One service's calls over the window: how many, how many failed, and the failures per 100 calls to one decimal place (0 when there were no calls). */
export type CallFigure = Readonly<{ calls: number; failures: number; failuresPer100: number }>;
export type CallFigures = Readonly<Record<CallService, CallFigure>>;

/** When the last call to a service succeeded and when the last failed, in the ledger's clock: undefined for a kind that has not happened in the window (A11-399). */
export type LastCalls = Readonly<{ ok?: number; failed?: number }>;

export type CallLedger = Readonly<{
  /** Counts one call to `service`, and whether it failed. */
  record: (service: CallService, failed: boolean) => void;
  /** Notes that a call to `service` just succeeded or failed without counting it: an attempt that is tried again, or one inside an outage already counted. It moves {@link CallLedger.lastCalls} and nothing else (A11-345). */
  observe: (service: CallService, failed: boolean) => void;
  /** Counts one call to `service`, and whether it failed, without moving {@link CallLedger.lastCalls}: a call that ended with no attempt of its own, refused by the breaker after its last attempt was observed (A11-345). */
  count: (service: CallService, failed: boolean) => void;
  figures: () => CallFigures;
  /** When the last good and the last failed call to `service` were made, within the window. */
  lastCalls: (service: CallService) => LastCalls;
}>;

/** The failures per 100 calls, to one decimal place. PURE. */
export const per100 = (failures: number, calls: number): number => (calls === 0 ? 0 : Math.round((failures / calls) * 1000) / 10);

/** A ledger of calls over the last CALL_WINDOW_MS as `now` says. */
export function createCallLedger(now: () => number = Date.now): CallLedger {
  const counts = Object.fromEntries(CALL_SERVICES.map((service) => [service, { calls: rollingCount(CALL_WINDOW_MS, now), failures: rollingCount(CALL_WINDOW_MS, now) }])) as Record<CallService, { calls: RollingCount; failures: RollingCount }>;
  const last = Object.fromEntries(CALL_SERVICES.map((service) => [service, {} as { ok?: number; failed?: number }])) as Record<CallService, { ok?: number; failed?: number }>;
  const inWindow = (at: number | undefined): number | undefined => (at !== undefined && at > now() - CALL_WINDOW_MS ? at : undefined);
  const ledger: CallLedger = {
    record: (service, failed) => {
      ledger.count(service, failed);
      ledger.observe(service, failed);
    },
    observe: (service, failed) => {
      last[service][failed ? "failed" : "ok"] = now();
    },
    count: (service, failed) => {
      counts[service].calls.add();
      if (failed) counts[service].failures.add();
    },
    lastCalls: (service) => ({ ok: inWindow(last[service].ok), failed: inWindow(last[service].failed) }),
    figures: () => Object.fromEntries(CALL_SERVICES.map((service) => {
      const calls = counts[service].calls.total();
      const failures = counts[service].failures.total();
      return [service, { calls, failures, failuresPer100: per100(failures, calls) }];
    })) as CallFigures,
  };
  return ledger;
}

/** This thread's ledger, which the seams count into and `/api/health` reads. */
export const callOutcomes: CallLedger = createCallLedger();

/** Whether an HTTP status is the service failing the call: too many requests, or its own error. PURE. */
export const statusFailed = (status: number): boolean => status === 429 || status >= 500;

/**
 * `fetchImpl` counting requests into `ledger`: every request as `as` when it is given, else each request to GitHub's API. A throw and a failing status are failures, and the answer, or the throw, is passed on
 * unchanged.
 */
export function countedFetch<F extends typeof fetch>(fetchImpl: F, ledger: CallLedger = callOutcomes, as?: CallService): F {
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const service = as ?? serviceOfUrl(input);
    if (service === null) return fetchImpl(input, init);
    try {
      const response = await fetchImpl(input, init);
      ledger.record(service, statusFailed(response.status));
      return response;
    } catch (err) {
      ledger.record(service, true);
      throw err;
    }
  }) as F;
}

/** The service a request's address names: GitHub's API, or null. The tracker's calls are counted by the fetch the loader gives it, not by address. PURE. */
export function serviceOfUrl(input: string | URL | Request): CallService | null {
  let host: string;
  try {
    host = new URL(typeof input === "string" || input instanceof URL ? input : input.url).hostname;
  } catch {
    return null;
  }
  return host === "api.github.com" ? "github" : null;
}

/** Every service's calls as one figure: the calls and the failures summed, and the failures per 100 worked out again from the sums (A11-436, the one failure figure `/api/health` serves). PURE. */
export function totalOf(figures: CallFigures): CallFigure {
  const calls = CALL_SERVICES.reduce((sum, service) => sum + figures[service].calls, 0);
  const failures = CALL_SERVICES.reduce((sum, service) => sum + figures[service].failures, 0);
  return { calls, failures, failuresPer100: per100(failures, calls) };
}

/** Two threads' figures added together, the failures per 100 worked out again from the sums. PURE. */
export function addCallFigures(first: CallFigures, second: CallFigures): CallFigures {
  return Object.fromEntries(CALL_SERVICES.map((service) => {
    const calls = first[service].calls + second[service].calls;
    const failures = first[service].failures + second[service].failures;
    return [service, { calls, failures, failuresPer100: per100(failures, calls) }];
  })) as CallFigures;
}

/** Whether `service`'s latest call within the window was a failure: a failure with no good call at or after it. */
const lastFailed = ({ ok, failed }: LastCalls): boolean => failed !== undefined && (ok === undefined || failed >= ok);

/**
 * Whether the board's own network calls work again after `crashedAt` (A11-399): some call to a service succeeded after it, and no service's latest call failed: herdr's too, since a start
 * that crashed on herdr not answering would crash again while it still does (A11-436). A service the board has not
 * called in the window is not failing. PURE.
 */
export function networkUpSince(ledger: CallLedger, crashedAt: number): boolean {
  const calls = CALL_SERVICES.map((service) => ledger.lastCalls(service));
  return calls.some(({ ok }) => ok !== undefined && ok > crashedAt) && !calls.some(lastFailed);
}
