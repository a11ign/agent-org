// @ts-check
// module: the host's health for a person (A11-478) -- `GET /api/host`: its load against its cores, each agent-org service's state, and what the last auto-update saw
//
// READ ONLY, AND APART FROM `/api/health`. `/api/health` is the watchdog's probe, and a `systemctl` call per service there would slow the probe that decides restarts; `board_status` reads this route beside it. The load and
// cores are the figures `fill` judges a hold by (`pool-start.ts`), each service's state is `serviceState`'s (`agent-org service status`), and the update is the status file `doctor`'s `update lag` reads. A service whose
// state cannot be read is `unknown`, with why, so one bad unit does not lose the others. The ticket hook refuses this path to every run (`BOARD_HOST_ROUTE_REFUSAL`).
import { availableParallelism, homedir, loadavg } from "node:os";
import { defaultServiceDeps, SERVICE_NAMES, type ServiceName, type ServiceState, serviceState } from "../install/service.ts";
import { readUpdateStatus, type StatusFile, updateStatusPath } from "../install/update-safety.ts";

/** One service: its state, or `unknown` with why. */
export type ServiceRow = Readonly<{ name: ServiceName; state: ServiceState | "unknown"; why?: string }>;

/** What `GET /api/host` answers: the 1, 5 and 15 minute load, the cores `fill` counts, every service of `SERVICE_NAMES`, and the update status file as read. */
export type HostRead = Readonly<{ load: readonly number[]; cores: number; services: readonly ServiceRow[]; update: StatusFile }>;

/** What the read reads through. */
export type HostDeps = Readonly<{ load: () => readonly number[]; cores: () => number; state: (name: ServiceName) => ServiceState; update: () => StatusFile }>;

/** The host as it stands, through `deps`. */
export function readHost(deps: HostDeps = defaultHostDeps()): HostRead {
  const services = SERVICE_NAMES.map((name): ServiceRow => {
    try {
      return { name, state: deps.state(name) };
    } catch (err) {
      return { name, state: "unknown", why: String((err as Error)?.message ?? err) };
    }
  });
  return { load: deps.load(), cores: deps.cores(), services, update: deps.update() };
}

/** This machine's load, cores, services and update status file. */
export function defaultHostDeps(): HostDeps {
  const service = defaultServiceDeps();
  return { load: loadavg, cores: availableParallelism, state: (name) => serviceState(name, service), update: () => readUpdateStatus(updateStatusPath(process.env, homedir())) };
}

/** What the route reads through: the host reader (the real one when absent). */
export type HostRouteDeps = Readonly<{ host?: () => HostRead }>;

/** `GET /api/host`: the host's health. Undefined for any other request. */
export async function hostRoute(deps: HostRouteDeps, method: string, path: string): Promise<[number, unknown] | undefined> {
  if (method !== "GET" || path !== "/api/host") return undefined;
  return [200, (deps.host ?? readHost)()];
}
