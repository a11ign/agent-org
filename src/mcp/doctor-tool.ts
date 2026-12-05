// @ts-check
// module: `agent-org mcp`'s doctor (A11-504) -- the host's `agent-org doctor`, read from the board: its FAIL and WARN rows by default, every row with `detail: true`
//
// The board runs the doctor in a child of its own (`GET /api/doctor`, `doctor-route.ts`), which takes minutes, so this read waits for it longer than any other call: {@link DOCTOR_READ_MS}.
import { DOCTOR_MS } from "../ticket-mode/after-merge/host-doctor.ts";
import type { DoctorLine } from "../ticket-mode/after-merge/observe.ts";
import type { DoctorAnswer } from "../ticket-mode/doctor-route.ts";
import { actionTool } from "./action-tools.ts";
import { type Args, DETAIL_SCHEMA, objectSchema, wantsDetail } from "./args.ts";
import type { BoardClient } from "./board-client.ts";
import { detailText, fitLines } from "./cap.ts";
import type { Tool, ToolAnswer } from "./protocol.ts";
import { READ_ONLY } from "./read-tools.ts";

/** What `doctor` needs: the board. */
export type DoctorDeps = Readonly<{ board: BoardClient }>;

/** How long the read waits for the board's answer: the doctor's own limit, and half a minute for the board to answer. */
export const DOCTOR_READ_MS = DOCTOR_MS + 30_000;

/** A row's verdict: FAIL for a failing check, WARN for one that is only a warning, null for one that passes. PURE. */
const verdictOf = (line: DoctorLine): "FAIL" | "WARN" | null => (line.ok ? null : line.warning === true ? "WARN" : "FAIL");

/** One FAIL or WARN row: its verdict, name and detail, and its fix when it has one. PURE. */
const rowLine = (verdict: string, { name, detail, fix }: DoctorLine): string => `${verdict} ${name}: ${detail}${typeof fix === "string" && fix !== "" ? ` (fix: ${fix})` : ""}`;

/** The doctor tool, over `deps`. */
export function doctorTools(deps: DoctorDeps): Tool[] {
  return [
    actionTool({ name: "doctor", title: "Host doctor", annotations: READ_ONLY, inputSchema: objectSchema({ detail: DETAIL_SCHEMA }),
      description: "Run the host's agent-org doctor through the board, in a child of its own: it takes up to five minutes. Concise by default: how many checks, then each FAIL and each WARN row with its fix; "
        + "detail: true answers every row as JSON." }, (args) => doctor(deps, args)),
  ];
}

/** `doctor(detail?)`: the host's doctor as the board ran it. */
async function doctor(deps: DoctorDeps, args: Args): Promise<ToolAnswer> {
  const { lines } = (await deps.board.read("/api/doctor", { timeoutMs: DOCTOR_READ_MS })) as DoctorAnswer;
  return { text: wantsDetail(args) ? detailText(lines) : conciseDoctor(lines) };
}

/** The concise answer: how many checks and how many fail or warn, then each FAIL row and each WARN row; or that all pass. PURE. */
export function conciseDoctor(lines: readonly DoctorLine[]): string {
  const fails = lines.filter((line) => verdictOf(line) === "FAIL");
  const warns = lines.filter((line) => verdictOf(line) === "WARN");
  if (fails.length + warns.length === 0) return `all ${lines.length} checks pass`;
  return fitLines(`${lines.length} checks: ${fails.length} FAIL, ${warns.length} WARN`, [...fails.map((line) => rowLine("FAIL", line)), ...warns.map((line) => rowLine("WARN", line))]);
}
