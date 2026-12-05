// @ts-check
// module: the host's health for a person (A11-478) -- `GET /api/host`: its load against its cores, each agent-org service's state, and what the last auto-update saw
//
// READ ONLY, AND APART FROM `/api/health`. `/api/health` is the watchdog's probe, and a `systemctl` call per service there would slow the probe that decides restarts; `board_status` reads this route beside it. The load and
// cores are the figures `fill` judges a hold by (`pool-start.ts`), each service's state is `serviceState`'s (`agent-org service status`), and the update is the status file `doctor`'s `update lag` reads. A service whose
// state cannot be read is `unknown`, with why, so one bad unit does not lose the others.
//
// THE BOARD THREAD ANSWERS IT, SO NO CALL HERE IS SYNCHRONOUS. Each service's `launchctl` or `systemctl` call is made asynchronously (`serviceStateAsync`), together, each within {@link STATE_MS}: six `spawnSync`
// calls would hold the board's loop on every read. The ticket hook refuses this path to every run (`BOARD_HOST_ROUTE_REFUSAL`).
import { execFile } from "node:child_process";
import { availableParallelism, homedir, loadavg } from "node:os";
import { defaultServiceDeps, type RunResult, SERVICE_NAMES, type ServiceName, type ServiceState, serviceStateAsync } from "../install/service.ts";
import { readUpdateStatus, type StatusFile, updateStatusPath } from "../install/update-safety.ts";

/** One service: its state, or `unknown` with why. */
export type ServiceRow = Readonly<{ name: ServiceName; state: ServiceState | "unknown"; why?: string }>;

/** What `GET /api/host` answers: the 1, 5 and 15 minute load, the cores `fill` counts, every service of `SERVICE_NAMES`, and the update status file as read. */
export type HostRead = Readonly<{ load: readonly number[]; cores: number; services: readonly ServiceRow[]; update: StatusFile }>;

/** What the read reads through. */
export type HostDeps = Readonly<{ load: () => readonly number[]; cores: () => number; state: (name: ServiceName) => Promise<ServiceState>; update: () => StatusFile }>;

/** The longest one service's state call may take before it is answered as failed. */
const STATE_MS = 5_000;

/** The host as it stands, through `deps`, every service's state read at once. */
export async function readHost(deps: HostDeps = defaultHostDeps()): Promise<HostRead> {
  const services = await Promise.all(SERVICE_NAMES.map(async (name): Promise<ServiceRow> => {
    try {
      return { name, state: await deps.state(name) };
    } catch (err) {
      return { name, state: "unknown", why: String((err as Error)?.message ?? err) };
    }
  }));
  return { load: deps.load(), cores: deps.cores(), services, update: deps.update() };
}

/** A result as `runWithin` gives it, from an asynchronous call's outcome. PURE. */
function resultOf(err: (Error & { code?: unknown; killed?: boolean }) | null, stdout: string, stderr: string): RunResult {
  if (err === null) return { status: 0, stdout, stderr };
  if (err.killed === true) throw new Error(`did not answer within ${STATE_MS / 1000} s`);
  if (typeof err.code !== "number") throw err;
  return { status: err.code, stdout, stderr };
}

/** `launchctl` or `systemctl` run asynchronously within {@link STATE_MS}; a call that cannot start, or does not finish, THROWS. Each command is named literally. */
function stateCall(file: "launchctl" | "systemctl", args: readonly string[]): Promise<RunResult> {
  const options = { encoding: "utf8", timeout: STATE_MS } as const;
  return new Promise((done, fail) => {
    const settle = (err: Error | null, stdout: string, stderr: string) => {
      try {
        done(resultOf(err, stdout, stderr));
      } catch (refused) {
        fail(refused);
      }
    };
    if (file === "launchctl") execFile("launchctl", [...args], options, settle);
    else execFile("systemctl", [...args], options, settle);
  });
}

/** This machine's load, cores, services and update status file. */
export function defaultHostDeps(): HostDeps {
  const service = defaultServiceDeps();
  return { load: loadavg, cores: availableParallelism, state: (name) => serviceStateAsync(name, service, stateCall), update: () => readUpdateStatus(updateStatusPath(process.env, homedir())) };
}

/** What the route reads through: the host reader (the real one when absent). */
export type HostRouteDeps = Readonly<{ host?: () => Promise<HostRead> }>;

/** `GET /api/host`: the host's health. Undefined for any other request. */
export async function hostRoute(deps: HostRouteDeps, method: string, path: string): Promise<[number, unknown] | undefined> {
  if (method !== "GET" || path !== "/api/host") return undefined;
  return [200, await (deps.host ?? readHost)()];
}
