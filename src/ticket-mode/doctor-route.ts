// @ts-check
// module: this host's doctor for a person (A11-504) -- `GET /api/doctor`: every check `agent-org doctor` makes, with whether it is only a warning and its fix
//
// THE AFTER-MERGE SWEEP'S CHILD, NOT THE BOARD'S THREAD. The doctor's checks spawn synchronously and take minutes, so the route runs it as the After-merge sweep does (`hostDoctorLines`, A11-377): in a child of
// its own, which the board waits for without holding its loop. Calls that come while one is running wait for that one, so a person asking twice starts one doctor. A child that fails is a 503 with its reason.
//
// THE TICKET HOOK REFUSES THIS PATH TO EVERY RUN (`BOARD_SETTINGS_ROUTE_REFUSAL`): a run reads the host through its brief, never through the person's key.
import { realExecAsync } from "../plugins/real-seams.ts";
import { hostDoctorLines } from "./after-merge/host-doctor.ts";
import type { DoctorLine } from "./after-merge/observe.ts";

/** What the doctor answers: its lines, or why it has none. */
export type DoctorRead = Awaited<ReturnType<typeof hostDoctorLines>>;

/** What `GET /api/doctor` answers when the doctor ran. */
export type DoctorAnswer = Readonly<{ lines: readonly DoctorLine[] }>;

/** `run`, shared by the calls that come while it is under way: one doctor at a time, whoever asks. */
export function sharedDoctor(run: () => Promise<DoctorRead>): () => Promise<DoctorRead> {
  let running: Promise<DoctorRead> | null = null;
  return () => {
    running ??= run().finally(() => { running = null; });
    return running;
  };
}

/** The host's doctor, in a child, shared by the calls that overlap it. */
export const defaultDoctor = sharedDoctor(() => hostDoctorLines(realExecAsync));

/** `GET /api/doctor`: the doctor's lines, or a 503 with why the child gave none. Undefined for any other request. */
export async function doctorRoute(doctor: () => Promise<DoctorRead>, method: string, path: string): Promise<[number, unknown] | undefined> {
  if (method !== "GET" || path !== "/api/doctor") return undefined;
  const read = await doctor();
  return "lines" in read ? [200, { lines: read.lines } satisfies DoctorAnswer] : [503, { error: `the doctor did not run: ${read.failure}` }];
}
