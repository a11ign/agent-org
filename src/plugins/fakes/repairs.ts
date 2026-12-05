// @ts-check
// module: the repairs a test gives a plugin's doctor rows (A11-500) -- core's own repairs over seams that record, so a plugin's repair says what core's would and runs nothing
//
// `agentOrg` and `guarded` are core's (`install/doctor-repair.ts`), so a test sees the line a core row's repair says, and `repairAll` dedupes them as it does on a machine. `agent-org`, the move aside and the host file
// edit are recorded: `ran` lists each `agent-org` call, `moved` each path moved aside, and `edits` the edits asked of `host`, which a test hands in.
import type { ExecResult, PluginRepairs } from "../manifest.ts";
import type { Edit } from "../../ticket-mode/json-edit.ts";
import { agentOrgRepair, guardedRepair, type RepairSeams } from "../../install/doctor-repair.ts";

/** What the fake repairs did. */
export type RepairsRecord = { ran: string[][]; moved: string[]; edits: Edit[][] };

const done: ExecResult = { status: 0, stdout: "", stderr: "" };

/** Repairs for a test: `host` is the host file as an edit reads it, and `agentOrg` what an `agent-org` call answers (exit 0 unless a test says). */
export function fakePluginRepairs(host: Readonly<Record<string, unknown>> = {}, agentOrg: (args: readonly string[]) => ExecResult = () => done): PluginRepairs & { record: RepairsRecord } {
  const record: RepairsRecord = { ran: [], moved: [], edits: [] };
  const seams = { agentOrg: (args: readonly string[]) => { record.ran.push([...args]); return Promise.resolve(agentOrg(args)); } } as Pick<RepairSeams, "agentOrg"> as RepairSeams;
  return {
    record,
    agentOrg: (args, runs) => agentOrgRepair(seams, args, runs),
    guarded: guardedRepair,
    moveAside: (path) => { record.moved.push(path); return `${path}.unreadable-test`; },
    editHostFile: (edits) => {
      const wanted = edits(host);
      if (wanted.length === 0) return null;
      record.edits.push([...wanted]);
      return "/host.json.before-repair-test";
    },
  };
}
