import { render, waitFor } from "@testing-library/react";
import { standFetch } from "../../test/fixtures.ts";
import { PERSONAL, queueingConfig } from "../../test/fixtures.ts";
import { completed, queueWith } from "../../test/runs/runs-stand.ts";
import { RunsApp } from "./RunsApp.tsx";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/runs");
});

const run = completed({ key: "A11-70", title: "A merged run", startedAgo: 40 * 60_000 });

const standOf = (idleFill?: { on: boolean; count: number; cap: number }) =>
  ({ connections: [PERSONAL], instances: { personal: { config: queueingConfig(), queue: { ...queueWith([run]), ...(idleFill === undefined ? {} : { idleFill }) } as never } } });

/**
 * The pool bar's idle fill note, or null when it draws none, once the bar is drawn.
 * @param stand the instances and their reads the page is drawn from
 */
async function note(stand: ReturnType<typeof standOf>): Promise<string | null> {
  render(<RunsApp fetchWith={standFetch(stand)} />);
  await waitFor(() => expect(document.querySelector(".pool-bar")).not.toBeNull());
  return document.querySelector(".pool-idle-fill")?.textContent ?? null;
}

describe("the idle fill on the pool bar", () => {
  it("reads 'Idle fill: <n> of <cap> today'", async () => {
    expect(await note(standOf({ on: true, count: 3, cap: 10 }))).toBe("Idle fill: 3 of 10 today");
  });

  it("reads 'Idle fill: cap reached' at the cap", async () => {
    expect(await note(standOf({ on: true, count: 10, cap: 10 }))).toBe("Idle fill: cap reached");
  });

  it("reads 'Idle fill: off' when the setting is off", async () => {
    expect(await note(standOf({ on: false, count: 0, cap: 10 }))).toBe("Idle fill: off");
  });

  it("says nothing from a board that sends no figure", async () => {
    expect(await note(standOf())).toBeNull();
  });
});
