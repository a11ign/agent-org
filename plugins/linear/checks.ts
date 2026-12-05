// @ts-check
// module: the Linear plugin's doctor checks -- the key is readable, Linear's MCP is connected for Claude Code (A11-159), and the board's calls to Linear mostly succeed (A11-359)
//
// Moved out of `install/doctor.ts` with the rows' names and words unchanged: `tracker key` and `linear mcp`. The key is read to prove it is there, and never printed.
// Linear's MCP is read from `claude mcp list`, which connects to each server, so "connected" is a real answer.
import type { PluginCheck, PluginDeps, PluginRepairs, PluginSettings, Repair } from "../../src/plugins/manifest.ts";
import { join } from "node:path";
import { CALLS_FILE, describeCounts, isFlagged, readCounts } from "./call-log.ts";
import { describeSource, keySource, readLinearKey, type KeySource } from "./key.ts";
import { rowCalls } from "./linear.ts";
import { filingLabels } from "./tracker-writes.ts";

const ok = (name: string, detail: string): PluginCheck => ({ name, ok: true, detail, fix: null });
const failed = (name: string, detail: string, fix: string): PluginCheck => ({ name, ok: false, detail, fix });

/** The key is readable from where the block says, and a key file is readable by no one else. */
export function keyCheck(settings: PluginSettings, deps: PluginDeps): PluginCheck {
  let source: KeySource;
  try {
    source = keySource(settings.key);
  } catch (error) {
    return failed("tracker key", (error as Error).message, "fix tickets.providers.tracker.key");
  }
  const where = describeSource(source);
  try {
    keyOf(source, deps);
  } catch {
    return failed("tracker key", `nothing readable at ${where}`, "keychain" in source
      ? `security add-generic-password -a "$USER" -s ${source.keychain} -w`
      : `write your Linear personal API key to ${source.path} with mode 600, or run \`agent-org onboard\``);
  }
  const mode = "path" in source ? deps.mode(source.path) : null;
  if ("path" in source && mode !== null && (mode & 0o077) !== 0) {
    return failed("tracker key", `${source.path} can be read by other users (mode ${(mode & 0o777).toString(8)})`, `chmod 600 ${source.path}`);
  }
  return ok("tracker key", `readable from ${where}`);
}

/** The key as the Keychain or the file gives it, through the deps' seams: `security` prints it on stdout, and a program that fails is a missing key. */
export function keyOf(source: KeySource, deps: Pick<PluginDeps, "exec" | "readFile">): string {
  const security = (args: string[]): string => {
    const result = deps.exec("security", args);
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout;
  };
  return readLinearKey(source, security, deps.readFile);
}

/** `claude mcp list` connects to each server, so it is given a minute, as doctor always gave it. */
const MCP_LIST_MS = 60_000;

/** Linear's MCP, which workers and planners read their tickets through, connected for Claude Code. */
export function mcpCheck(deps: PluginDeps): PluginCheck {
  const listed = mcpList(deps);
  const add = "run `agent-org onboard`, which registers it with the Linear key, or `claude mcp add --scope user --transport http linear https://mcp.linear.app/mcp --header \"Authorization: Bearer <key>\"`";
  if (listed === null) return failed("linear mcp", "`claude mcp list` could not run", "install Claude Code and put `claude` on PATH, then run `agent-org onboard`");
  const line = listed.split("\n").find((entry) => entry.startsWith("linear:"));
  if (line === undefined) return failed("linear mcp", "Claude Code has no `linear` MCP, so workers cannot read their tickets", add);
  return /Connected/.test(line) ? ok("linear mcp", line.trim())
    : failed("linear mcp", line.trim(), "`claude mcp get linear` says why; a key that changed is fixed by `claude mcp remove linear --scope user`, then `agent-org onboard`");
}

/** What `claude mcp list` printed, or null when it could not run. */
function mcpList(deps: Pick<PluginDeps, "exec">): string | null {
  const result = deps.exec("claude", ["mcp", "list"], { timeoutMs: MCP_LIST_MS });
  return result.status === 0 ? result.stdout : null;
}

/** What a person does when the calls count cannot be read: the board writes it afresh after its next call to Linear. */
const UNKNOWN_FIX = `remove the file; the board writes ${CALLS_FILE} afresh with its next call to Linear, and the row reads the rate again`;

/** Whether a read failed because the file is not there (ENOENT), as against a file that is there and could not be read. */
const isMissing = (err: unknown): boolean =>
  (err as { code?: unknown } | null)?.code === "ENOENT" || (err instanceof Error && /ENOENT/.test(err.message));

/**
 * The board's calls to Linear over the last hour (A11-359): the count the board writes beside its state (`call-log.ts`), flagged when more than one call in a hundred failed. A board that has made no call in the hour, or has
 * never written the count, has nothing to flag. A count that is there and cannot be read or parsed fails: the health it reports is unknown, not fine.
 */
export function callsCheck(deps: Pick<PluginDeps, "readFile" | "stateDir" | "repairs">, now: number = Date.now()): PluginCheck {
  const name = "linear calls";
  const path = join(deps.stateDir, CALLS_FILE);
  let text: string;
  try {
    text = deps.readFile(path);
  } catch (err) {
    // Only a file that is not there means "no call yet". One that is there and cannot be read leaves the board's Linear health unknown, which is not a pass.
    if (isMissing(err)) return ok(name, "the board has recorded no call to Linear yet");
    return unknownCalls(name, `${CALLS_FILE} could not be read (${err instanceof Error ? err.message : String(err)}), so whether the board's calls to Linear fail is unknown`, path, deps.repairs);
  }
  const counts = readCounts(text);
  if (counts === null) return unknownCalls(name, `${CALLS_FILE} is not a count of calls, so whether the board's calls to Linear fail is unknown`, path, deps.repairs);
  if (now - counts.at >= counts.windowMs) return ok(name, "the board has made no call to Linear in the last hour");
  const said = describeCounts(counts);
  return isFlagged(counts)
    ? failed(name, said, "the board's connections to Linear are failing: read its journal for the `Linear: a call failed` lines and their reasons (`ECONNRESET`, `UND_ERR_SOCKET`, a timeout)")
    : ok(name, said);
}

/** The calls count's row, failed with `detail`, and the repair {@link UNKNOWN_FIX} asks of a person, where the deps give repairs (A11-500): the file moved aside, so the board writes it afresh and nothing is lost. */
function unknownCalls(name: string, detail: string, path: string, repairs: PluginRepairs | undefined): PluginCheck {
  const row = failed(name, detail, UNKNOWN_FIX);
  return repairs === undefined ? row : { ...row, repair: repairs.guarded(`move ${path} aside, so the board writes it afresh`, () => `moved ${path} to ${repairs.moveAside(path)}`) };
}

/** The setting the ticket label is read from, as the row and its fix name it. */
const LABEL_SETTING = "tickets.providers.tracker.ticketLabel";

/** The label the tracker contract and its fake file with (A11-476): the one value the `ticket label` row's repair writes, and only when the team has a label of exactly that name. */
export const TICKET_MODE_LABEL = "Ticket mode";

/** The block's `ticketLabel` (A11-476): the label `file_ticket` gives every ticket it files, or null when it is unset or blank. PURE. */
export const ticketLabelOf = (settings: PluginSettings): string | null =>
  (typeof settings.ticketLabel === "string" && settings.ticketLabel.trim() !== "" ? settings.ticketLabel.trim() : null);

/** The team a ticket with no parent is filed in, and the labels it can give one: one name per label, so a name the team and the workspace both hold is there twice. */
type FilingLabels = Readonly<{ team: string; labels: readonly string[] }>;

/** {@link FilingLabels}, read from Linear with the block's key. THROWS when the key cannot be read, no team is left to file in, or Linear refuses. */
const labelsOf = (settings: PluginSettings, deps: PluginDeps): Promise<FilingLabels> =>
  filingLabels(rowCalls({ key: keyOf(keySource(settings.key), deps), request: deps.freshFetch ?? deps.fetch }), deps.pick);

/**
 * The label `file_ticket` gives every ticket it files (A11-500): it fails when `ticketLabel` is unset or names a label the team a ticket is filed in lacks, since `file_ticket` then refuses every call, and it names the
 * team's labels. An unset label is repaired only when the team has exactly one candidate for {@link TICKET_MODE_LABEL} ({@link oneTicketModeLabel}): any other value is a choice of which label tickets are filed with, which no command knows. Labels that cannot be
 * read leave the row unknown, which is not a pass.
 */
export async function labelCheck(settings: PluginSettings, deps: PluginDeps): Promise<PluginCheck> {
  const name = "ticket label";
  const label = ticketLabelOf(settings);
  const setFix = `set ${LABEL_SETTING} to the label tickets are filed with`;
  let read: FilingLabels;
  try {
    read = await labelsOf(settings, deps);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    return label === null ? failed(name, `${LABEL_SETTING} is not set, so \`file_ticket\` refuses every ticket, and the team's labels could not be read: ${why}`, setFix)
      : failed(name, `${LABEL_SETTING} is ${label}, and whether the team a ticket is filed in has it is unknown: its labels could not be read: ${why}`, "fix what it names, then run `agent-org doctor` again");
  }
  const { team, labels } = read;
  const listed = labels.length === 0 ? `team ${team} has no labels` : `team ${team}'s labels are ${[...new Set(labels)].join(", ")}`;
  if (label === null) {
    const unset = failed(name, `${LABEL_SETTING} is not set, so \`file_ticket\` refuses every ticket: ${listed}`, setFix);
    return oneTicketModeLabel(labels) && deps.repairs !== undefined ? { ...unset, repair: labelRepair(deps.repairs) } : unset;
  }
  return labels.includes(label) ? ok(name, `${label}, which team ${team} has`)
    : failed(name, `${LABEL_SETTING} is ${label}, which team ${team} lacks, so \`file_ticket\` refuses every ticket: ${listed}`, `set ${LABEL_SETTING} to one of team ${team}'s labels, or add a label named ${label} to the team`);
}

/**
 * The `ticket label` row's repair (A11-500): the setting written as {@link TICKET_MODE_LABEL}, through core's host-file writer, which keeps the old file beside it. A tracker block that names no provider is onboard's to
 * write whole, and a label set since the row was read is left as it is.
 */
function labelRepair(repairs: PluginRepairs): Repair {
  return repairs.guarded(`write ${LABEL_SETTING} as ${TICKET_MODE_LABEL}`, () => {
    const backup = repairs.editHostFile((host) => {
      const tracker = (host.tickets as { providers?: { tracker?: unknown } } | undefined)?.providers?.tracker;
      if (typeof tracker !== "object" || tracker === null || typeof (tracker as { provider?: unknown }).provider !== "string") {
        throw new Error("the host file has no tracker block that names its provider to put the label in: run `agent-org onboard`, which writes it");
      }
      return ticketLabelOf(tracker as PluginSettings) === null ? [{ path: ["tickets", "providers", "tracker", "ticketLabel"], value: TICKET_MODE_LABEL }] : [];
    });
    return backup === null ? `${LABEL_SETTING} is set already, so nothing was written` : `wrote ${LABEL_SETTING} as ${TICKET_MODE_LABEL}, and the old host file is kept at ${backup}`;
  });
}

/**
 * Whether the labels leave exactly one candidate for {@link TICKET_MODE_LABEL}: one label of exactly that name, and no other that differs from it only in case or spaces. Two candidates (the team's and the
 * workspace's, or `Ticket mode` beside `ticket mode`) are a choice of which label tickets are filed with, which no command knows (A11-500). PURE.
 */
export function oneTicketModeLabel(labels: readonly string[]): boolean {
  const candidates = labels.filter((name) => name.trim().toLowerCase() === TICKET_MODE_LABEL.toLowerCase());
  return candidates.length === 1 && candidates[0] === TICKET_MODE_LABEL;
}
