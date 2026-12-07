// module: what a merged pull request found, as the code host reads it (A11-167)
//
// A dependent ticket's planner is given what each blocker's pull request found. That is the pull request's title and body, which summarise it and say what it found when there is no write-up, and the
// markdown sections its diff ADDED: a write-up's new section is a heading among the added lines of a `.md` file. No heading is named here, because a write-up's heading is whatever its author chose
// (announcement-emulator#3 added `### Scripted replay` to its spike write-up). The pull request is read from its repository's snapshot (`pull-snapshot.ts`, A11-365), and its diff by the REST read of the pull request asked for a diff, which is conditional (`conditional-reads.ts`): a merged pull request's diff never changes, so it costs nothing after the first.
import type { MergedFindings, FindingsSection } from "../../src/plugins/contracts/code-host.ts";
import type { AsyncGh } from "./gh.ts";
import { pullOf } from "./reviews.ts";
import type { PullSnapshots } from "./pull-snapshot.ts";

/** The most characters one section's text keeps: a write-up's section is a few paragraphs, and a section past this is cut, with the cut said. */
export const SECTION_CHARS = 20_000;

/** The files a pull request adds to that are not write-ups: its acceptance file, its changesets and the changelog the release writes. */
const NOT_WRITE_UP = /(^|\/)(\.acceptance|\.changeset)\/|(^|\/)CHANGELOG\.md$/;

const HEADING = /^(#{1,6})\s+(\S.*)$/;

/** The file a `diff --git a/<path> b/<path>` header names, or null. PURE. */
const fileOfHeader = (line: string): string | null => /^diff --git a\/(.+) b\/(.+)$/.exec(line)?.[2] ?? null;

const cut = (text: string): string => (text.length > SECTION_CHARS ? `${text.slice(0, SECTION_CHARS)}\n(cut at ${SECTION_CHARS} characters)` : text);

/** Whether `pull` is a merged pull request with a title and a number. */
const isMerged = (pull: { number: number; title: string; state: string } | undefined): pull is { number: number; title: string; body: string | null; state: string } =>
  pull?.state === "MERGED" && typeof pull.title === "string" && Number.isInteger(pull.number);

/**
 * WHAT THE MERGED PULL REQUEST AT `url` FOUND, or `null` for "could not ask": a refused `gh`, an answer that does not parse, and a pull request that has not merged, whose findings are not final.
 * `null` is never "it found nothing": a caller that passes findings on must not read a failed read as an empty one.
 */
export async function readMergedFindings(url: string, snapshots: PullSnapshots, gh: AsyncGh): Promise<MergedFindings | null> {
  try {
    return await findingsOfPull(url, snapshots, gh);
  } catch (error) {
    void error; // no read is "cannot say", which the caller asks again on
    return null;
  }
}

/** The findings of the merged pull request at `url`, read from `snapshots` and, for its diff, with `gh`, or null for a pull request that is no pull request or has not merged. */
async function findingsOfPull(url: string, snapshots: PullSnapshots, gh: AsyncGh): Promise<MergedFindings | null> {
  const address = pullOf(url);
  if (address === null) return null;
  const pull = (await snapshots.pull(address.repository, address.number))?.node as { number: number; title: string; body: string | null; state: string } | undefined;
  if (!isMerged(pull)) return null;
  return { title: pull.title, number: pull.number, body: pull.body ?? "", sections: addedSections(await gh(["api", "-H", "Accept: application/vnd.github.v3.diff", `repos/${address.repository}/pulls/${address.number}`])) };
}

/**
 * The sections a diff adds to the markdown files that are write-ups: for each added heading, its text and the added lines under it until the next added heading. Lines the diff only shows
 * as context, and removed lines, are left out, and so is a heading inside a fenced code block. Added text with no added heading above it in its file is not a section, and the pull request's body
 * covers it. PURE.
 */
export function addedSections(diff: string): FindingsSection[] {
  const reader = new SectionReader();
  for (const line of diff.split("\n")) reader.read(line);
  return reader.finish();
}

/** The read of a diff: the sections it has closed, the file it is in (null when that is no write-up), the section it has open and whether it is inside a fenced code block. */
class SectionReader {
  private readonly sections: FindingsSection[] = [];
  private file: string | null = null;
  private open: { file: string; heading: string; lines: string[] } | null = null;
  private fenced = false;

  /** Reads one `line` of the diff. */
  read(line: string): void {
    const header = fileOfHeader(line);
    if (header !== null) {
      this.startFile(header);
      return;
    }
    if (this.file === null) return;
    this.trackFence(line);
    if (!line.startsWith("+") || line.startsWith("+++")) return;
    this.readAdded(this.file, line.slice(1));
  }

  /** Closes the last section and returns every one the diff added. */
  finish(): FindingsSection[] {
    this.close();
    return this.sections;
  }

  private startFile(header: string): void {
    this.close();
    this.fenced = false;
    this.file = header.endsWith(".md") && !NOT_WRITE_UP.test(header) ? header : null;
  }

  private trackFence(line: string): void {
    // A hunk starts with the fence state unknown, taken as closed. A context line is in the new file as well as the old, so it moves the fence state like an added one; a removed line is in neither.
    if (line.startsWith("@@")) this.fenced = false;
    if (line.startsWith(" ") && line.slice(1).trimStart().startsWith("```")) this.fenced = !this.fenced;
  }

  private readAdded(file: string, added: string): void {
    if (added.trimStart().startsWith("```")) this.fenced = !this.fenced;
    const heading = this.fenced ? null : HEADING.exec(added);
    if (heading === null) {
      this.open?.lines.push(added);
      return;
    }
    this.close();
    this.open = { file, heading: added.trim(), lines: [] };
  }

  private close(): void {
    if (this.open !== null) this.sections.push({ file: this.open.file, heading: this.open.heading, text: cut(this.open.lines.join("\n").trim()) });
    this.open = null;
  }
}
