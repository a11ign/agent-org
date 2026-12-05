import { type ReactNode, useState } from "react";
import { SECRET_WORDS, CONTROL_LABEL } from "../../../src/ticket-mode/plugins-section.ts";
import { ConcernSettings } from "./ConcernSettings.tsx";
import { CommandLine } from "./CopyButton.tsx";
import { usePage } from "./PageContext.ts";
import { Dot } from "./StatusDot.tsx";
import { buttonsOf, checkRowsOf, concernRows, hasChoice, lockReasons, pickOf, purposeOf, shownPlugin, statusOf, titleOf, type CheckRow, type Concern, type Plugin } from "./plugins-model.ts";

/** Fixed copy under the boards' Reviewer and Code host cards: what the concern does, since neither has a setting of its own to draw. */
const NOTES: Readonly<Partial<Record<Concern["concern"], ReactNode>>> = {
  reviewer: "Starts the gate's codex reviewer once for each ready pull request head. It has no settings of its own. If reviews are required and this is off, no reviewer starts and the check above fails.",
  codeHost: (
    <>Pull requests, reviews and checks all go through GitHub, as the identity the host file names. Every other part of agent-org asks this plugin; none calls <code>gh</code> itself.</>
  ),
};

const PUBLISHER_WARNING = "This is the publish run's instruction. A wrong one lets it act outside this machine, or in your accounts.";

type Secret = Plugin["secrets"][number];

/** What a plugin is and where it is, in the sentence today's board gave it: "Reads the tracker. Bundled with agent-org." */
const placeOf = (plugin: Plugin): string => `${plugin.description} ${plugin.where}.`;

/** One concern as a card: its name, purpose, plugin and status in the header, and, open, its checks, secrets, choice of plugin, settings and controls. */
export function ConcernCard({ concern, open, onToggle }: Readonly<{ concern: Concern; open: boolean; onToggle: () => void }>) {
  return (
    <section className="plugin-card" aria-label={titleOf(concern)}>
      <Head concern={concern} open={open} onToggle={onToggle} />
      {open ? <Body concern={concern} /> : null}
    </section>
  );
}

function Body({ concern }: Readonly<{ concern: Concern }>) {
  const { unchecked, view } = usePage();
  // A concern of one plugin acts on it whatever its state; a concern with a choice acts on the plugin that is chosen, and the choice picks another.
  const target = shownPlugin(concern) ?? (concern.plugins.length === 1 ? concern.plugins[0] : null);
  const groups = concernRows(view, concern);
  return (
    <div className="plugin-body">
      {checkRowsOf(concern, unchecked).map((row) => <Check key={`${row.name}|${row.detail}`} row={row} />)}
      {target === null || hasChoice(concern) ? null : <p className="plugin-note">{placeOf(target)}</p>}
      {target === null ? null : <Secrets concern={concern} plugin={target} />}
      {hasChoice(concern) ? <ActivePlugin concern={concern} /> : null}
      {concern.concern === "publisher" && groups.length > 0 ? <p className="plugin-warning">{PUBLISHER_WARNING}</p> : null}
      <ConcernSettings groups={groups} />
      {NOTES[concern.concern] === undefined ? null : <p className="plugin-note">{NOTES[concern.concern]}</p>}
      {target === null ? null : <Actions concern={concern} plugin={target} />}
    </div>
  );
}

/** One check of a plugin: what was checked, what it found in words, and the fix to run with a Copy button each. */
function Check({ row }: Readonly<{ row: CheckRow }>) {
  return (
    <div className="plugin-check">
      <span className="plugin-check-dot"><Dot tone={row.tone} /></span>
      <div className="plugin-check-text">
        <div className="plugin-check-name">{row.name}</div>
        <div className={`tone-text-${row.tone}`}>{row.detail}</div>
        {row.fixes.map((fix) => (
          <div key={fix} className="plugin-check-fix"><CommandLine label="Fix:" text={fix} what="fix" /></div>
        ))}
      </div>
    </div>
  );
}

/**
 * A plugin's secrets: a write-only field for each the page takes once the plugin is installed, on this machine's own instance (A11-445), and the command that sets each, which a person may
 * run on the host instead. A plugin not installed shows its install command too.
 */
function Secrets({ concern, plugin }: Readonly<{ concern: Concern; plugin: Plugin }>) {
  const { controls } = usePage();
  if (plugin.secrets.length === 0) return null;
  return (
    <div className="plugin-panel">
      <p className="plugin-panel-words">{SECRET_WORDS}</p>
      {plugin.installed ? null : <CommandLine label="Install:" text={plugin.installCommand} />}
      {plugin.secrets.map((secret) => {
        const drawn = controls && plugin.installed && secret.field !== null;
        return (
          <div key={secret.setting} className="plugin-panel">
            {drawn && secret.field !== null ? <SecretField concern={concern} plugin={plugin} secret={{ ...secret, field: secret.field }} /> : null}
            <CommandLine label={drawn ? "Or on the host:" : `Set ${secret.setting}:`} text={secret.command} />
          </div>
        );
      })}
    </div>
  );
}

/**
 * A secret's write-only field (A11-445): a password input, which the browser never shows, with the place the value is stored and the key a save also points at it. The value is cleared as
 * it is sent, and nothing the page reads afterwards holds it, so a reload shows the field empty.
 */
function SecretField({ concern, plugin, secret }: Readonly<{ concern: Concern; plugin: Plugin; secret: Secret & Readonly<{ field: NonNullable<Secret["field"]> }> }>) {
  const { answer, changes } = usePage();
  const [value, setValue] = useState("");
  const ready = !changes.busy && value.trim() !== "";
  const save = () => {
    if (!ready) return;
    changes.storeSecret(plugin, concern, secret.setting, value, answer);
    setValue("");
  };
  const { place, sets } = secret.field;
  return (
    <form className="plugin-add" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <label className="plugin-add-field">
        <span className="plugin-command-label">Set {secret.setting}:</span>
        <input type="password" className="plugin-add-input" autoComplete="off" spellCheck={false} placeholder="Paste it here: it is not shown again" value={value}
          onChange={(event) => setValue(event.target.value)} />
      </label>
      <button type="submit" className="primary primary-small" disabled={!ready}>Save {secret.setting}</button>
      <span className="plugin-lock">Stored in {place}{sets === null ? "" : `, and ${sets} is set to point at it`}, then {plugin.name}'s check runs.</span>
    </form>
  );
}

/** The "Active plugin" choice of a concern with more than one plugin. Picking another acts at once, after the backend's confirmation where it asks for one. */
function ActivePlugin({ concern }: Readonly<{ concern: Concern }>) {
  const { answer, controls, changes } = usePage();
  const switched = changes.switched?.concern === concern.concern ? changes.switched : null;
  return (
    <div className="plugin-choice">
      <fieldset className="plugin-choices">
        <legend className="plugin-choices-legend">Active plugin</legend>
        {concern.plugins.map((plugin) => {
          const pick = pickOf(plugin);
          const blocked = !controls || changes.busy || (pick !== null && (pick.action === null || pick.reason !== null));
          return (
            <label key={plugin.name} className={`plugin-choice-option${plugin.enabled ? " plugin-choice-option-on" : ""}`}>
              <input type="radio" name={`active-${concern.concern}`} checked={plugin.enabled} disabled={pick !== null && blocked} readOnly={pick === null}
                onChange={() => pick !== null && pick.action !== null && changes.act(pick.action, plugin, concern, answer)} />
              <span>
                <span className="plugin-choice-name">{plugin.name}</span>
                <span className="plugin-choice-words">{placeOf(plugin)}</span>
                {pick === null || pick.reason === null ? null : <span className="plugin-choice-reason">{pick.action === null ? `Install with ${pick.reason}.` : pick.reason}</span>}
              </span>
            </label>
          );
        })}
      </fieldset>
      {switched === null ? null : (
        <div className="plugin-switched">Switching runs <code>agent-org plugin enable {switched.name}</code> and needs a restart.</div>
      )}
    </div>
  );
}

/** The buttons of the plugin a card acts on, each off with the plan's reason beside it when the plan refuses it. */
function Actions({ concern, plugin }: Readonly<{ concern: Concern; plugin: Plugin }>) {
  const { answer, controls, changes } = usePage();
  const buttons = buttonsOf(plugin);
  const reasons = lockReasons(plugin);
  const keepsSettings = plugin.controls.offered.includes("disable") && plugin.controls.refused.disable === undefined;
  if (!controls || (buttons.length === 0 && reasons.length === 0)) return null;
  return (
    <div className="plugin-actions">
      {buttons.map((name) => (
        <button key={name} type="button" className="ghost" aria-label={`${CONTROL_LABEL[name]} ${plugin.name}`} disabled={changes.busy || plugin.controls.refused[name] !== undefined}
          onClick={() => changes.act(name, plugin, concern, answer)}>
          {CONTROL_LABEL[name]}
        </button>
      ))}
      {reasons.map((reason) => <span key={reason} className="plugin-lock">{reason}</span>)}
      {keepsSettings ? <span className="plugin-lock">Disabled plugins keep their settings, for <code>agent-org plugin enable {plugin.name}</code>.</span> : null}
    </div>
  );
}

function Head({ concern, open, onToggle }: Readonly<{ concern: Concern; open: boolean; onToggle: () => void }>) {
  const { unchecked } = usePage();
  const shown = shownPlugin(concern);
  const status = statusOf(concern, unchecked);
  return (
    <button type="button" className="plugin-head" aria-expanded={open} onClick={onToggle}>
      <Chevron />
      <span className="plugin-name">{titleOf(concern)}</span>
      <span className="plugin-purpose">{purposeOf(concern)}</span>
      <span className="plugin-which">
        <span className="plugin-which-name">{shown?.name ?? "None"}</span>
        {shown === null ? null : <span className="plugin-chip">v{shown.contract}</span>}
      </span>
      <span className={`plugin-status tone-text-${status.tone}`}><Dot tone={status.tone} />{status.text}</span>
    </button>
  );
}

function Chevron() {
  return (
    <svg className="plugin-chevron" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M4.5 2.5L8 6l-3.5 3.5" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A package the registry refused: a red row with doctor's reason and fix, since it names no concern. */
export function RefusedPackage({ plugin, failure }: Readonly<{ plugin: string; failure: Readonly<{ why: string; fix: string }> }>) {
  return (
    <section className="plugin-card" aria-label={plugin}>
      <div className="plugin-head plugin-head-static">
        <span className="plugin-name">{plugin}</span>
        <span className="plugin-purpose">Refused by the registry</span>
        <span className="plugin-status tone-text-danger"><Dot tone="danger" />Failed</span>
      </div>
      <div className="plugin-body">
        <Check row={{ name: plugin, detail: failure.why, tone: "danger", fixes: [failure.fix] }} />
      </div>
    </section>
  );
}
