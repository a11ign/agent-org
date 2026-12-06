// #4738: the window rungs and the Haiku clamp, and that a route's window reaches the agent as `--autocompact`. Pure: no network, no clock, no files.
// no-token: gh -- nothing here calls `gh`
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  agentArgs, agentTierProfile, AUTOCOMPACT_WINDOW_TOKENS, clampWindow, EFFORTS, HAIKU_AUTOCOMPACT_WINDOW_TOKENS, HAIKU_MODEL_ID, LARGE_WINDOW_TOKENS, LARGEST_WINDOW_TOKENS,
  modelRefusal, ordinaryTierProfile, profileFor, SONNET_WINDOW_RUNGS, windowCeiling,
} from "./worker-profile.ts";

const AT = (args: string[]): number => Number(args[args.indexOf("--autocompact") + 1]);

test("the Sonnet rungs start at today's window and rise: 200k, 400k, 600k", () => {
  assert.deepEqual([...SONNET_WINDOW_RUNGS], [AUTOCOMPACT_WINDOW_TOKENS, LARGE_WINDOW_TOKENS, LARGEST_WINDOW_TOKENS]);
  assert.deepEqual([AUTOCOMPACT_WINDOW_TOKENS, LARGE_WINDOW_TOKENS, LARGEST_WINDOW_TOKENS], [200_000, 400_000, 600_000]);
});

test("clampWindow: a Haiku model never exceeds its prompt ceiling, whatever it is offered, and a Sonnet model is held only at the largest rung", () => {
  for (const offered of [LARGE_WINDOW_TOKENS, LARGEST_WINDOW_TOKENS, 10_000_000]) assert.equal(clampWindow(HAIKU_MODEL_ID, offered), HAIKU_AUTOCOMPACT_WINDOW_TOKENS);
  assert.equal(clampWindow("haiku", LARGE_WINDOW_TOKENS), HAIKU_AUTOCOMPACT_WINDOW_TOKENS, "an alias is a Haiku model too");
  assert.equal(clampWindow("sonnet", LARGE_WINDOW_TOKENS), LARGE_WINDOW_TOKENS, "the control: the clamp does not touch a Sonnet window below its ceiling");
  assert.equal(clampWindow("sonnet", 10_000_000), LARGEST_WINDOW_TOKENS);
  assert.equal(windowCeiling(HAIKU_MODEL_ID), HAIKU_AUTOCOMPACT_WINDOW_TOKENS);
  assert.equal(clampWindow(HAIKU_MODEL_ID, 50_000), 50_000, "and a window already under the ceiling is left");
});

test("ordinaryTierProfile is the ordinary worker's model and effort at the window asked, and reaches the agent as `--autocompact`", () => {
  const ordinary = profileFor("ready-row-unclaimed");
  assert.ok(!("refusal" in ordinary));
  const profile = ordinaryTierProfile({ autocompactWindow: LARGE_WINDOW_TOKENS, why: "x" });
  assert.deepEqual([profile.kind, profile.model, profile.effort, profile.autocompactWindow], ["claude", ordinary.model, ordinary.effort, LARGE_WINDOW_TOKENS]);
  assert.equal(AT(agentArgs(profile)), LARGE_WINDOW_TOKENS);
  assert.equal(AT(agentArgs(ordinary)), AUTOCOMPACT_WINDOW_TOKENS, "the control: a profile with no window still starts at the ordinary one");
});

// 2026-12-06: OpenCode joins claude and codex as a worker kind a row can be assigned to (`agent:` labels,
// below). Every claim here has a positive and a negative control, as this repo's tests keep.

test("the effort vocabularies are per product, and opencode's is the one entry 'none': thinking is the model's, in its #variant", () => {
  assert.deepEqual([...EFFORTS.opencode], ["none"]);
  assert.deepEqual(Object.keys(EFFORTS), ["claude", "codex", "opencode"]);
});

test("an opencode worker is started with --auto and nothing else -- the one documented, measured never-stop-to-ask flag", () => {
  assert.deepEqual(agentArgs({ kind: "opencode", model: "ai-server/qwen4-35b-a3b", effort: "none" }), ["--auto"]);
  assert.notDeepEqual(agentArgs({ kind: "codex", model: "gpt-5.6-luna", effort: "high" }), ["--auto"], "the control: codex keeps its own spelling");
});

test("modelRefusal: an opencode model is provider/model[#variant] as `opencode models` prints them, and a claude alias is refused for it", () => {
  assert.equal(modelRefusal("opencode", "ai-server/qwen4-35b-a3b"), null);
  assert.equal(modelRefusal("opencode", "provider/model#high"), null, "the variant spelling `opencode run` documents");
  assert.match(modelRefusal("opencode", "haiku") ?? "", /not an opencode model/);
  assert.match(modelRefusal("opencode", "Sonnet") ?? "", /not an opencode model/);
  assert.equal(modelRefusal("codex", "gpt-5.6-luna"), null, "codex keeps its existing shape-free behaviour");
  assert.equal(modelRefusal("claude", "sonnet"), null, "claude's alias check stays in profileFor");
});

const rowWith = (labels: readonly string[]) => ({ number: 4999, labels, body: "" });

test("an agent: label names the product a row is assigned to: opencode gets its kind and 'none', codex the ordinary effort", () => {
  const opencode = agentTierProfile(rowWith(["ready", "agent:opencode/ai-server/qwen4-35b-a3b"]));
  assert.ok(opencode !== null);
  assert.deepEqual([opencode.kind, opencode.model, opencode.effort, opencode.autocompactWindow],
    ["opencode", "ai-server/qwen4-35b-a3b", "none", AUTOCOMPACT_WINDOW_TOKENS]);
  assert.match(opencode.why, /host's opencode config/, "the model is the row's expectation of the host, said where it is read");
  const codex = agentTierProfile(rowWith(["agent:codex/gpt-5.6-luna"]));
  const ordinary = profileFor("ready-row-unclaimed");
  assert.ok(!("refusal" in ordinary) && codex !== null);
  assert.deepEqual([codex.kind, codex.model, codex.effort], ["codex", "gpt-5.6-luna", ordinary.effort], "codex accepts the ordinary effort, so it is read from it");
});

test("every agent-label refusal is said with its fix and gives the ordinary profile -- a mislabelled row still spawns", () => {
  const refusals: [readonly string[], RegExp][] = [
    [["agent:opencode"], /names no model -- write `agent:opencode\/<model>`/],
    [["agent:gemini/x/y"], /not an agent kind this org can spawn; known kinds: opencode, codex/],
    [["agent:claude/sonnet"], /names the kind every engineer already is/],
    [["agent:opencode/haiku"], /not an opencode model/],
    [["agent:opencode/ai-server/x", "agent:codex/gpt-5.6-luna"], /one row, one agent/],
    [["agent:opencode/ai-server/x", "tier:haiku"], /contradiction a person must resolve/],
  ];
  for (const [labels, why] of refusals) {
    const said: string[] = [];
    assert.equal(agentTierProfile(rowWith(labels), { log: (line) => said.push(line) }), null, labels.join(", "));
    assert.equal(said.length, 1, `${labels.join(", ")}: one line, and it names the fix`);
    assert.match(said[0], why);
    assert.match(said[0], /#4999/, "the line names the row");
  }
  const silent: string[] = [];
  assert.equal(agentTierProfile(rowWith(["ready"]), { log: (line) => silent.push(line) }), null, "the control: no label is the common case");
  assert.deepEqual(silent, [], "and it is silent");
});
