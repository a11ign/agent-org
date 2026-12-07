// module: `doctor --fix`'s move of a host file's old keys into the provider blocks under `tickets.providers` (A11-144)
//
// THE MOVE IS PURE. `migrateHost` returns the host file with every key `providers.ts` reads as an alias moved to its place, and the moves it made. It
// keeps every other key, the `_`-prefixed prose among them, in the order the file holds them. A block is added only for a provider whose alias moved.
//
// NO BEHAVIOUR CHANGES, AND IT IS PROVED AT RUN TIME. `planHostFix` reads the old and the new host with the settings reader and with the strict host
// reader, and REFUSES to write unless both read the same, with `connectors` compared as a set, since a move may list them in another order. A
// refusal names the settings that differ. The file is backed up beside itself before the new one replaces it.
import { resolveProviders, type AliasRead, type ProviderBlock } from "../ticket-mode/providers.ts";
import { parseTicketSettings } from "../ticket-mode/settings.ts";
import type { Catalog } from "../plugins/manifest.ts";
import { defaultCatalog, isTrackerConnector } from "../plugins/registry.ts";
import { writeAtomic } from "./write-atomic.ts";
import { withoutKeys } from "../lib/without-keys.ts";

type Host = Record<string, unknown>;

const isObject = (value: unknown): value is Host => typeof value === "object" && value !== null && !Array.isArray(value);

/** Each block's name in the file, and the place a value of a block's alias goes: `tickets.providers.<block>`. */
const blockOf = (place: string): ProviderBlock => place.split(".")[2] as ProviderBlock;

/** The tracker plugins' patterns of `tickets.connectors`, and the rest, which stay: a tracker's patterns are the ones its manifest's tooling names a server for. */
const isTrackerPattern = (catalog: Catalog) => (pattern: unknown): boolean => isTrackerConnector(catalog, pattern);

/** Whether a host file names a `primary` project, which the strict reader requires and a ticket-only host does not have (A11-144). */
const hasPrimary = (text: string): boolean => Object.hasOwn(JSON.parse(text) as Host, "primary");

/** What `doctor --fix` does with a host file, decided before anything is written. */
export type HostFix =
  | Readonly<{ kind: "nothing"; reason: string }>
  | Readonly<{ kind: "refused"; reason: string }>
  | Readonly<{ kind: "move"; text: string; moves: readonly AliasRead[]; lines: readonly string[] }>;

/**
 * The move for a host file's text, or why there is none. A host with no alias to move is `nothing`, so a second run changes nothing. A move that
 * would read differently is `refused`, naming what differs, and nothing is written.
 */
export async function planHostFix(text: string, catalog: Catalog = defaultCatalog()): Promise<HostFix> {
  const host = JSON.parse(text) as Host;
  const { host: next, moves } = migrateHost(host, catalog);
  if (moves.length === 0) return { kind: "nothing", reason: "no key is read as an alias: the host file already names its providers" };
  const migrated = `${JSON.stringify(next, null, 2)}\n`;
  const differing = await differences(text, migrated, catalog);
  if (differing.length > 0) return { kind: "refused", reason: `the migrated host file would read differently, in ${differing.join(" and ")}, so nothing is written` };
  return { kind: "move", text: migrated, moves, lines: lineChanges(text, migrated) };
}

/** The settings two host files read that differ, by name, or none. */
async function differences(before: string, after: string, catalog: Catalog): Promise<string[]> {
  // A file the ticket settings refuse has no settings to compare, so two refusals would agree by their text and prove nothing.
  if (settingsOf(before, catalog).startsWith("refused:")) return ["the host file as it is, which the ticket settings refuse, so there are no settings to keep"];
  const names = [];
  if (settingsOf(before, catalog) !== settingsOf(after, catalog)) names.push("the ticket settings");
  // A ticket-only host has no project for the strict reader to read, so only its ticket settings are compared there.
  if (hasPrimary(before) && (await hostConfigOf(before)) !== (await hostConfigOf(after))) names.push("the host file's own settings (the gh wrapper's and the units')");
  return names;
}

/** The settings a host file reads, compared the way the migration must keep them: `connectors` as a set, and each object's keys in order. */
function settingsOf(text: string, catalog: Catalog): string {
  try {
    const flat = withoutKeys(parseTicketSettings(JSON.parse(text), undefined, undefined, catalog), "providers");
    return canonicalJson({ ...flat, connectors: [...flat.connectors].sort() });
  } catch (err) {
    return `refused: ${(err as Error).message}`;
  }
}

/** A JSON text with each object's keys sorted, so a comparison does not depend on the order a file was written in. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => (isObject(item) ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item));
}

/**
 * The host file as the strict host reader reads it: the file the units and the `gh` wrapper are rendered from. A file that reader refuses is compared by
 * its refusal, so two files it refuses the same way read the same. The reader is loaded here and not at the top of this module: loading it loads the
 * project declaration, which a ticket-only machine has none of, so `doctor` must not load it on that host.
 */
async function hostConfigOf(text: string): Promise<string> {
  const { parseHostConfig } = await import("../host-config.ts");
  try {
    return canonicalJson(parseHostConfig(text));
  } catch (err) {
    return `refused: ${(err as Error).message}`;
  }
}

/**
 * The host file with every alias moved to its place (A11-144). `connectors` moves only its tracker plugins' patterns, and a stale alias, whose block already holds
 * the same value, is removed and not copied. The file it returns is not checked here: `planHostFix` checks it.
 */
export function migrateHost(host: Host, catalog: Catalog = defaultCatalog()): Readonly<{ host: Host; moves: readonly AliasRead[] }> {
  const draft = new HostDraft(host);
  const resolved = resolveProviders(host, catalog);
  for (const alias of resolved.aliases) moveAlias(draft, alias, { blocks: resolved.blocks, catalog });
  return Object.freeze({ host: draft.host, moves: resolved.aliases });
}

type MoveContext = Readonly<{ blocks: ReturnType<typeof resolveProviders>["blocks"]; catalog: Catalog }>;

function moveAlias(draft: HostDraft, alias: AliasRead, { blocks, catalog }: MoveContext): void {
  if (alias.old === "tickets.connectors") {
    draft.moveConnectors(alias, blocks.tracker.provider, catalog);
    return;
  }
  const value = draft.takeOld(alias.old);
  if (alias.stale || value === undefined) return;
  draft.putNew(alias.new, value, blocks[blockOf(alias.new)].provider);
}

/** The host file as the move changes it: a copy of the file it was made from, which the moves take keys from and put them into. The file itself is not changed. */
class HostDraft {
  readonly #host: Host;

  constructor(host: Host) {
    this.#host = structuredClone(host);
  }

  /** The host file, with the moves made so far. */
  get host(): Host {
    return this.#host;
  }

  /** `tickets.connectors` moves its Linear patterns to the tracker, and keeps the rest; a stale alias is only removed. */
  moveConnectors(alias: AliasRead, provider: string, catalog: Catalog): void {
    const tickets = this.#host.tickets as Host;
    const list = Array.isArray(tickets.connectors) ? tickets.connectors : [];
    const linear = list.filter(isTrackerPattern(catalog));
    const rest = list.filter((pattern) => !isTrackerPattern(catalog)(pattern));
    if (rest.length > 0) tickets.connectors = rest;
    else delete tickets.connectors;
    if (!alias.stale && linear.length > 0) this.putNew(alias.new, linear, provider);
  }

  /** Each old key's value is removed from the file, and returned, or undefined when the file holds none. */
  takeOld(old: string): unknown {
    if (old === "github.identity") return this.#takeIdentity();
    const { holder, key } = this.#holderOf(old);
    const value = holder[key];
    delete holder[key];
    return value;
  }

  /** `github.identity` is removed and returned, and a `github` block it leaves empty goes with it. */
  #takeIdentity(): unknown {
    const github = isObject(this.#host.github) ? this.#host.github : {};
    const value = github.identity;
    delete github.identity;
    if (Object.keys(github).length === 0) delete this.#host.github;
    return value;
  }

  /** The object that holds the `old` key, and the key's name in it. */
  #holderOf(old: string): { holder: Host; key: string } {
    if (old === "gh") return { holder: this.#host, key: "gh" };
    const tickets = this.#host.tickets as Host;
    if (old === "tickets.planner.state") return { holder: tickets.planner as Host, key: "state" };
    return { holder: tickets, key: old.slice("tickets.".length) };
  }

  /** Puts a moved value under its new place, in the block it names, or does nothing for the parts that are the provider's name alone. */
  putNew(place: string, value: unknown, provider: string): void {
    const block = this.#blockFor(blockOf(place), provider);
    const setting = place.split(".").slice(3).join(".");
    if (setting === "") {
      if (isObject(value)) Object.assign(block, value);
      return;
    }
    if (setting !== "provider") block[setting] = value;
  }

  /** A block of `providers` that the move creates, with the provider the resolver reads it as: the alias moved, so the block names what it was. */
  #blockFor(block: ProviderBlock, provider: string): Host {
    const tickets = this.#host.tickets as Host;
    const providers = isObject(tickets.providers) ? tickets.providers : {};
    tickets.providers = providers;
    if (!isObject(providers[block])) providers[block] = { provider };
    return providers[block] as Host;
  }
}

/** The lines the move removes and adds, as `-` and `+` lines: which of the file's lines are not in the other, in the order they are in it. */
function lineChanges(before: string, after: string): string[] {
  const old = new Set(before.split("\n"));
  const fresh = new Set(after.split("\n"));
  return [...before.split("\n").filter((line) => !fresh.has(line)).map((line) => `- ${line}`),
    ...after.split("\n").filter((line) => !old.has(line)).map((line) => `+ ${line}`)];
}

/** The moves, as the doctor says them: each old key, and its place, and whether a block already held it. */
export function describeMoves(moves: readonly AliasRead[]): string[] {
  return moves.map(({ old, new: place, stale }) => (stale ? `${old}: the same value is already at ${place}, so ${old} is only removed` : `${old} moves to ${place}`));
}

/**
 * Writes the move: the old file is kept beside the new one, as `<host file>.before-providers-<UTC time>`, with mode 0600, and the new file replaces it.
 * The host file keeps its mode. `writeFile` is injected, so a test writes nothing.
 */
export function writeHostFix(path: string, before: string, after: string, mode: number, now: Date, write: typeof writeAtomic = writeAtomic): string {
  const stamp = now.toISOString().replace(/[:.]/g, "-");
  const backup = `${path}.before-providers-${stamp}`;
  write(backup, before, 0o600);
  write(path, after, mode);
  return backup;
}
