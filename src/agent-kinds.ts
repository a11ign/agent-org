/**
 * THE PRODUCTS BESIDE CLAUDE: what is particular to a codex or an opencode worker -- its effort vocabulary, the model shape its CLI resolves, and the arguments it is started
 * with. A leaf: `worker-profile.ts` reads these into its tables and `agent-label.ts` checks a row's label against them, and neither is imported here.
 */
/**
 * OpenCode has NO effort flag: thinking is part of the MODEL, spelled in the model string's `#variant`
 * (`opencode run --model provider/model#variant`, `opencode --help` v2.4.5, measured 2026-12-06). The
 * honest vocabulary is therefore the one entry a profile may declare: an opencode profile says `none`,
 * and a variant that encodes thinking lives in the model, not in this table.
 */
export const OPENCODE_EFFORTS = Object.freeze(["none"]);

/**
 * An opencode model as `opencode models` prints it: `provider/model`, optionally `provider/model#variant`
 * (v2.4.5, measured 2026-12-06; e.g. `local/qwen3-coder-30b`). The model half may hold
 * further slashes, colons, dots and underscores, because `opencode models` prints ids like
 * `openrouter/anthropic/claude-sonnet-4` and `ollama/qwen3:32b` as they are (PR review, 2026-12-06: the
 * first shape of this pattern rejected both, and a refused label quietly starts a claude worker). A claude
 * alias fails this shape -- no slash -- which is the same trap this file's history records for codex
 * reviewers: a table that named only a model would hand an opencode worker an alias its CLI cannot resolve.
 */
const OPENCODE_MODEL_SHAPE = /^[A-Za-z0-9][\w.-]*\/[^\s#]+(#[\w.-]+)?$/;

/** Why `model` cannot be a worker's of the given `kind`, or `null` when it can. Shared by `worker-profile.ts`'s `profileFor` and `agent-label.ts`'s `agentTierProfile`. */
export function modelRefusal(kind: "claude" | "codex" | "opencode", model: string): string | null {
  if (kind === "opencode" && !OPENCODE_MODEL_SHAPE.test(model)) {
    return `"${model}" is not an opencode model -- write provider/model[#variant] as \`opencode models\` prints them`;
  }
  return null;
}

/**
 * A codex worker's arguments for `profile`, and for `launch`'s `claimedWorktree` when it has one. NOT `--dangerously-bypass-approvals-and-sandbox`, which was the first spelling here and
 * is wrong: that flag drops the SANDBOX as well as the prompts, and this host deliberately runs `sandbox_mode = "workspace-write"`. What a spawned worker needs is "never stop to
 * ask", which is `approval_policy = "never"` -- already this box's own setting, passed explicitly so a spawned worker does not depend on a config file it did not write.
 *
 * THE SANDBOX STAYS FOR THE REVIEWER, and an ENGINEER -- a spawn that claims a tree -- runs `danger-full-access` (PR review, 2026-12-06). MEASURED the same day with codex-cli
 * 0.163.0 on this box, a codex engineer cannot do its job under `workspace-write` in ANY configuration: `git add`/`git commit` die with `Unable to create .../index.lock: Operation
 * not permitted` -- in a claimed LINKED worktree whose gitdir lives in the primary checkout, AND in a full clone whose `.git` is inside the workspace root -- while the network is
 * denied by default too, so `gh pr create` could not run either. `writable_roots` over the primary's `.git` admits non-exclusive writes there but still refuses the lock's exclusive
 * create (both the `codex sandbox` harness and a real `codex exec` session). `danger-full-access` commits in a linked worktree AND reaches the network (api.github.com answered 200),
 * and it is the codex spelling of the claude engineer's own `--dangerously-skip-permissions`: the same throwaway pane on the agent host, against a checkout the org owns, bounded by
 * the repository's own guards. A REVIEWER is given no claimed tree and keeps its workspace-write bytes byte for byte: it reads, it never commits, and it runs today. FOLLOW-UP: if a
 * codex release makes `workspace-write` admit git's lock creation again, the sandboxed engineer posture returns here with the measurement that re-admits it.
 */
export function codexArgs(profile: { model: string; effort: string }, launch: { claimedWorktree?: string }): string[] {
  const sandbox = launch.claimedWorktree === undefined ? "workspace-write" : "danger-full-access";
  return ["-m", profile.model, "-c", `model_reasoning_effort="${profile.effort}"`, "-c", 'approval_policy="never"', "-c", `sandbox_mode="${sandbox}"`];
}

/**
 * An opencode worker's arguments: `--auto` IS THE OPENCODE HALF OF "NEVER STOP TO ASK", and it is the ONLY flag passed, on purpose.
 *
 * MEASURED 2026-12-06, opencode v2.4.5 (`opencode --help`): `--auto` is documented as "Auto-approve permissions that are not explicitly denied" -- the mechanical equivalent of
 * codex's `approval_policy="never"` and claude's `--dangerously-skip-permissions`. It is not a nicety: herdrdev/herdr#4557 shows an OpenCode permission prompt reading `working`, not
 * `blocked`, so a worker that stops to ask is invisible to the board AND unwakeable until a human finds it -- the exact failure #1744's BLOCKED line exists for, one product over.
 *
 * `--model` IS NOT PASSED BECAUSE IT COULD NOT BE VERIFIED: it is not in the TUI's documented flags, and a non-tty `opencode` prints help for ANY flag (`--model x` and `--zzz-bogus`
 * alike), so no reading of this CLI can tell acceptance from refusal. The model reaches the session through the host's own opencode config, and an `agent:`-labelled row's model is
 * the row's declared expectation of it (`agent-label.ts`). FOLLOW-UP: measure `--model` on a real tty; if it is accepted, pass the profile's model here and say so with the date.
 */
export function opencodeArgs(): string[] {
  return ["--auto"];
}
