/**
 * The herdr program itself, for `herdr-upkeep.ts`, which exports it on: running `herdr`, the version it prints, and the newest version `herdr.dev` publishes. A herdr UPGRADE is a person's step, so this
 * module only reads versions and never runs `herdr update`.
 */
import { spawnSync } from "node:child_process";
import { compareReleaseTags, isReleaseTag } from "../lib/release-tag.ts";
import type { Env } from "./paths.ts";
import type { RunResult } from "./service.ts";

/** Where herdr publishes its newest version, by channel (`herdr channel show`). */
const LATEST_URL: Readonly<Record<string, string>> = { stable: "https://herdr.dev/latest.json", preview: "https://herdr.dev/preview.json" };

/** The first line of what a run said in `result`, on stderr or else stdout, or its exit status when it said nothing. */
export const firstLine = (result: RunResult): string => (result.stderr || result.stdout).trim().split("\n")[0] || `exit ${result.status}`;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** herdr's own newest version, as `herdr.dev` publishes it, or why it is not known. */
export type HerdrNewest = Readonly<{ version: string }> | Readonly<{ why: string }>;

const BARE_VERSION = /\d+\.\d+\.\d+/;

/** The version in `versionText`, the text of `herdr --version` (`herdr 0.9.3`), or null when it holds none. */
export const herdrVersionOf = (versionText: string): string | null => BARE_VERSION.exec(versionText)?.[0] ?? null;

/** Whether herdr `installed` is behind `newest`, both bare versions (`0.9.3`). A version that is not `x.y.z` is not known, never behind. */
export function herdrBehind(installed: string, newest: string): boolean {
  const [have, want] = [`v${installed}`, `v${newest}`];
  return isReleaseTag(have) && isReleaseTag(want) && compareReleaseTags(have, want) < 0;
}

export type HerdrRun = (args: string[], env?: Env) => RunResult;

/**
 * herdr's newest version: its channel (`herdr channel show`: `stable` or `preview`) names the file `herdr.dev` publishes, whose `version` is a bare `0.9.5`. Never throws; a version that cannot be
 * read is `why`. Async because the read is HTTP: `update` reads it before it takes its lock and hands the answer to `herdrUpkeep`.
 * @param run runs `herdr`
 * @param getJson the JSON at a URL
 */
export async function fetchHerdrNewest(run: HerdrRun, getJson: (url: string) => Promise<unknown> = fetchJson): Promise<HerdrNewest> {
  try {
    return await newestOnChannel(run, getJson);
  } catch (err) {
    return { why: String((err as Error).message).split("\n")[0] };
  }
}

async function newestOnChannel(run: HerdrRun, getJson: (url: string) => Promise<unknown>): Promise<HerdrNewest> {
  const channel = run(["channel", "show"]);
  if (channel.status === null) return { why: `herdr cannot run: ${firstLine(channel)}` };
  const url = LATEST_URL[channel.status === 0 ? channel.stdout.trim() : "stable"] ?? LATEST_URL.stable;
  const body = await getJson(url);
  const version = isObject(body) && typeof body.version === "string" ? body.version : "";
  return /^\d+\.\d+\.\d+$/.test(version) ? { version } : { why: `${url} gives no version of the form x.y.z` };
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

/** `herdr` run with `args` as the person, with `env` added to this process's: a program that cannot start is a result with no status and the reason in its stderr. */
export const runHerdr: HerdrRun = (args, env) => {
  const result = spawnSync("herdr", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 600_000, ...(env === undefined ? {} : { env: { ...process.env, ...env } }) });
  if (result.error) return { status: null, stdout: "", stderr: result.error.message };
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};
