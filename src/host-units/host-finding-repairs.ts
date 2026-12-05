import type { Repair } from "../plugins/manifest.ts";

/** The part of a host-drift finding the runner reads: every finding type of `host:check` has these. */
export type RepairableFinding = Readonly<{ unit: string; problem: string; repair?: Repair }>;

/**
 * `host:check --fix` (A11-500): runs the repair of each of `findings` (or, with `dryRun`, says what it would run), one at a time and in order, through the doctor's own runner (`repairAll`), so the rule that an
 * `access` or `frozen` fix is left for a person lives in one place. Answers one line for each finding that carries a repair. A finding is a failure by being one, so each is a failed row named
 * `<unit>: <problem>`; no host repair restarts what live runs use, so no run is ever live to it. NEVER THROWS: a repair that fails is its line. The caller diagnoses again to see what is left.
 *
 * THE RUNNER IS IMPORTED HERE, NOT WITH THIS MODULE: the work gate imports `host-units.ts`, which imports this, and a static import would load the doctor's whole repair graph into every process that reads host drift.
 */
export async function repairHostFindings(findings: readonly RepairableFinding[], { dryRun }: Readonly<{ dryRun: boolean }>): Promise<string[]> {
  const { repairAll } = await import("../install/doctor-repair.ts");
  const rows = findings.map(({ unit, problem, repair }) => ({ name: `${unit}: ${problem}`, ok: false, ...(repair === undefined ? {} : { repair }) }));
  return repairAll(rows, { context: "doctor", dryRun, runsLive: () => false });
}

/**
 * Why `args` (the command line) may not run, or null when they may: `--fix` and `--dry-run` are modes of the check's repairs only. `host:install` is this same program with `--install`, and before the repairs it refused
 * both flags as unknown, so `host:install --dry-run` must still refuse rather than install for real; `--json` prints the findings and repairs nothing; and `--dry-run` alone would read as a repair that ran nothing.
 */
export function repairFlagsRefusal(args: readonly string[]): string | null {
  const repairFlags = ["--fix", "--dry-run"].filter((flag) => args.includes(flag));
  if (repairFlags.length === 0) return null;
  const other = ["--install", "--unattended", "--json"].find((flag) => args.includes(flag));
  if (other !== undefined) return `${repairFlags.join(" and ")} cannot go with ${other}: they are modes of the check's repairs, \`agent-org host:check --fix [--dry-run]\``;
  if (!args.includes("--fix")) return "--dry-run is a mode of the repairs: use `agent-org host:check --fix --dry-run`";
  return null;
}

/** `finding` as it leaves the process (`host:check --json`): its repair is something to run here, and stays here. */
export function withoutRepair<T extends RepairableFinding>(finding: T): Omit<T, "repair"> {
  return Object.fromEntries(Object.entries(finding).filter(([key]) => key !== "repair")) as Omit<T, "repair">;
}
