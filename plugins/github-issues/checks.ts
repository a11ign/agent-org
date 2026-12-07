// @ts-check
// module: the GitHub Issues plugin's doctor checks -- the settings are well formed and the token is readable, and a token file is readable by no one else (A11-447)
//
// The token is read to prove it is there, and never printed.
import type { PluginCheck, PluginDeps, PluginSettings } from "../../src/plugins/manifest.ts";
import { describeSource, type IssuesSettings, issuesSettings, readToken } from "./settings.ts";

const ok = (name: string, detail: string): PluginCheck => ({ name, ok: true, detail, fix: null });
const failed = (name: string, detail: string, fix: string): PluginCheck => ({ name, ok: false, detail, fix });

/** The block names a repository and a prefix, the token is readable from where it says, and a token file is mode 600. */
export function tokenCheck(settings: PluginSettings, deps: PluginDeps): PluginCheck {
  const read = settingsOrFailure(settings);
  if ("ok" in read) return read;
  return unreadableTokenCheck(read, deps) ?? tokenModeCheck(read, deps);
}

const CHECK_NAME = "tracker key";

/** The tracker block of `settings`, read, or the failed check that says what is wrong with it. */
function settingsOrFailure(settings: PluginSettings): IssuesSettings | PluginCheck {
  try {
    return issuesSettings(settings);
  } catch (error) {
    return failed(CHECK_NAME, (error as Error).message, "fix tickets.providers.tracker in host.json");
  }
}

/** The failed check of a token `deps` cannot read from where `read` says, or null when they can. */
function unreadableTokenCheck(read: IssuesSettings, deps: PluginDeps): PluginCheck | null {
  try {
    readToken(read.token, deps);
    return null;
  } catch {
    return failed(CHECK_NAME, `nothing readable at ${describeSource(read.token)}`, "keychain" in read.token
      ? `security add-generic-password -a "$USER" -s ${read.token.keychain} -w`
      : `write a GitHub token that can read and write the issues of ${read.owner}/${read.repo} to ${read.token.path} with mode 600`);
  }
}

/** The check of a readable token of `read`: it fails for a token file `deps` says others can read. */
function tokenModeCheck(read: IssuesSettings, deps: PluginDeps): PluginCheck {
  const where = describeSource(read.token);
  const mode = "path" in read.token ? deps.mode(read.token.path) : null;
  if (mode !== null && (mode & 0o077) !== 0) return failed(CHECK_NAME, `${where} can be read by other users (mode ${(mode & 0o777).toString(8)})`, `chmod 600 ${where}`);
  return ok(CHECK_NAME, `readable from ${where}, for the issues of ${read.owner}/${read.repo}`);
}
