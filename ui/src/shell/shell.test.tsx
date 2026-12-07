import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { HERE, OTHER, PERSONAL, queueOf, standFetch, ticket, WORK, type InstanceAnswers, type Stand } from "../../test/fixtures.ts";
import { TicketsPage } from "../tickets/TicketsPage.tsx";
import { EmptyState } from "../lifecycle/EmptyState.tsx";
import { Lifecycle } from "../lifecycle/Lifecycle.tsx";
import { ListSkeleton } from "../lifecycle/Skeleton.tsx";
import type { Page } from "./routes.ts";
import { ShellFrame } from "./ShellFrame.tsx";
import { ShellProvider, useShell } from "./ShellProvider.tsx";

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, "", "/tickets");
});

/** The shell on `page`, reading from a stand-in instance; resolves once the sidebar has its first answers. */
async function shellOn(page: Page, stand: Stand = {}) {
  const fetchWith = standFetch(stand);
  const view = render(
    <ShellProvider fetchWith={fetchWith}>
      <ShellFrame page={page}>
        {page === "tickets" ? <TicketsPage /> : <QueuePage />}
      </ShellFrame>
    </ShellProvider>,
  );
  await waitFor(() => expect((screen.getByLabelText("Instance") as HTMLSelectElement).disabled).toBe(false));
  return { ...view, fetchWith };
}

/** What the shell frames on every page but Tickets in these checks: the queue's lifecycle (the skeleton, the empty panel, the error banner, the unreachable frame) under a heading. The pages' own islands are checked with them. */
function QueuePage() {
  const { queue, connection } = useShell();
  return (
    <>
      <h1 className="page-heading">A page</h1>
      <Lifecycle view={queue} skeleton={<ListSkeleton label="Loading a page" />} empty={<EmptyState title="Nothing here" text="Nothing was read." />} connection={connection?.name ?? ""}>
        {() => <p>The queue was read.</p>}
      </Lifecycle>
    </>
  );
}

const textOf = (element: HTMLElement): string => element.textContent ?? "";
const sidebar = () => screen.getByRole("complementary", { name: "Atomaut" });
/** The connection pill: the sidebar's status that says Connected or Unreachable (a skeleton is a status too). */
const pill = (): HTMLElement => {
  const found = within(sidebar()).getAllByRole("status").find((status) => /^(Connected|Unreachable)/.test(textOf(status)));
  if (found === undefined) throw new Error("no connection pill in the sidebar");
  return found;
};
/** The top bar's mark and tabs (A11-427): in the document at every width, drawn only at 1024px and below, which a component check, with no stylesheet, does not see. */
const inTopBar = (element: Element): boolean => element.closest(".tabs, .topbar-brand") !== null;
/** The sidebar's own Main navigation, drawn above 1024px. */
const sidebarNav = (): HTMLElement => {
  const found = screen.getAllByRole("navigation", { name: "Main" }).find((nav) => !inTopBar(nav));
  if (found === undefined) throw new Error("no Main navigation in the sidebar");
  return found;
};
const mainNav = () => within(sidebarNav());
/** The sidebar's own link named `name`: Tickets, Runs, Outcomes and Lessons in its Main navigation, Settings at its foot. */
const sidebarLink = (name: string | RegExp): HTMLElement => {
  const found = within(sidebar()).getAllByRole("link", { name }).filter((link) => !inTopBar(link));
  if (found.length !== 1) throw new Error(`${found.length} sidebar links named ${String(name)}`);
  return found[0];
};
/** The top bar's tabs (A11-427). */
const tabs = () => within(screen.getAllByRole("navigation", { name: "Main" }).find(inTopBar) as HTMLElement);

describe("the instance switcher", () => {
  const stand: Stand = {
    connections: [HERE, PERSONAL, WORK],
    instances: { here: { tickets: [ticket({ key: "A11-1" })] }, personal: { tickets: [ticket({ key: "A11-2" }), ticket({ key: "A11-3" })], queue: queueOf("running") } },
  };

  it("lists this instance and the configured connections by the backend's own labels", async () => {
    await shellOn("tickets", stand);
    const options = within(screen.getByLabelText("Instance")).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["here (this machine)", "personal", "work"]);
  });

  it("is drawn with one connection as well", async () => {
    await shellOn("tickets");
    expect(within(screen.getByLabelText("Instance")).getAllByRole("option")).toHaveLength(1);
  });

  it("opens on this machine's instance and reads under /c/<name>/api", async () => {
    const { fetchWith } = await shellOn("tickets", stand);
    await waitFor(() => expect(fetchWith.paths).toContain("/c/here/api/queue"));
    expect(fetchWith.paths).toEqual(expect.arrayContaining(["/api/connections", "/c/here/api/config", "/c/here/api/tickets"]));
  });

  it("opens on the connection a link names, over the one remembered", async () => {
    localStorage.setItem("ticket-mode.connection", JSON.stringify(["work"]));
    history.replaceState(null, "", "/tickets?connection=personal");
    await shellOn("tickets", stand);
    expect((screen.getByLabelText("Instance") as HTMLSelectElement).value).toBe("personal");
  });

  it("remembers the connection a link names, so the page a click goes to opens on it too, and remembers no name it does not list", async () => {
    localStorage.setItem("ticket-mode.connection", JSON.stringify(["work"]));
    history.replaceState(null, "", "/runs/A11-1?connection=personal");
    await shellOn("tickets", stand);
    await waitFor(() => expect(JSON.parse(localStorage.getItem("ticket-mode.connection") ?? "[]")).toEqual(["personal"]));
    cleanup();
    history.replaceState(null, "", "/tickets?connection=nowhere");
    await shellOn("tickets", stand);
    expect(JSON.parse(localStorage.getItem("ticket-mode.connection") ?? "[]")).toEqual(["personal"]);
  });

  it("opens on the connection this browser remembers", async () => {
    localStorage.setItem("ticket-mode.connection", JSON.stringify(["work"]));
    await shellOn("tickets", stand);
    expect((screen.getByLabelText("Instance") as HTMLSelectElement).value).toBe("work");
  });

  it("remembers a choice and moves every read to the other instance, with its own data", async () => {
    const { fetchWith } = await shellOn("tickets", stand);
    await waitFor(() => expect(textOf(mainNav().getByRole("link", { name: /Tickets/ }))).toContain("1"));
    fireEvent.change(screen.getByLabelText("Instance"), { target: { value: "personal" } });
    expect(JSON.parse(localStorage.getItem("ticket-mode.connection") ?? "[]")).toEqual(["personal"]);
    await waitFor(() => expect(textOf(mainNav().getByRole("link", { name: /Tickets/ }))).toContain("2"));
    expect(fetchWith.paths).toEqual(expect.arrayContaining(["/c/personal/api/config", "/c/personal/api/tickets", "/c/personal/api/queue"]));
    await waitFor(() => expect(textOf(mainNav().getByRole("link", { name: /Runs/ }))).toContain("1"));
  });

  it("starts the reads again from loading on a switch, so the other instance's counts never show on this one", async () => {
    await shellOn("tickets", { connections: [HERE, PERSONAL], instances: { here: { tickets: [ticket({ key: "A11-1" })] } } });
    await waitFor(() => expect(textOf(mainNav().getByRole("link", { name: /Tickets/ }))).toBe("Tickets1"));
    fireEvent.change(screen.getByLabelText("Instance"), { target: { value: "personal" } });
    expect(textOf(mainNav().getByRole("link", { name: /Tickets/ }))).toBe("Tickets");
    expect(within(sidebar()).getByRole("status", { name: "Loading projects and goals" })).toBeTruthy();
    await waitFor(() => expect(textOf(mainNav().getByRole("link", { name: /Tickets/ }))).toBe("Tickets0"));
  });

});

describe("the connections list", () => {
  it("shows a connections file the service refused, in its own words, beside this machine's instance", async () => {
    await shellOn("tickets", { refusal: "connections: work has no host" });
    expect(textOf(screen.getByRole("alert"))).toContain("connections: work has no host");
    expect(within(screen.getByLabelText("Instance")).getAllByRole("option")).toHaveLength(1);
  });

  it("reads the connections again on Retry", async () => {
    const { fetchWith } = await shellOn("tickets", { refusal: "connections: work has no host" });
    const before = fetchWith.paths.filter((path) => path === "/api/connections").length;
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(fetchWith.paths.filter((path) => path === "/api/connections").length).toBe(before + 1));
  });

  it("keeps the refusal and the list when Retry's read of the connections fails", async () => {
    const stand: { -readonly [Key in keyof Stand]: Stand[Key] } = { refusal: "connections: work has no host" };
    await shellOn("tickets", stand);
    stand.connectionsFail = true;
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(within(screen.getByLabelText("Instance")).getAllByRole("option")).toHaveLength(1));
    await new Promise((done) => setTimeout(done, 50));
    expect(textOf(screen.getByRole("alert"))).toContain("connections: work has no host");
    expect(within(screen.getByLabelText("Instance")).getAllByRole("option")).toHaveLength(1);
  });

  it("leaves an empty list when the connections cannot be read, and reads /api at the root", async () => {
    const fetchWith = standFetch({ connectionsFail: true });
    render(<ShellProvider fetchWith={fetchWith}><ShellFrame page="tickets"><TicketsPage /></ShellFrame></ShellProvider>);
    await waitFor(() => expect(fetchWith.paths).toContain("/api/queue"));
    expect(within(screen.getByLabelText("Instance")).queryAllByRole("option")).toHaveLength(0);
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() => expect(fetchWith.paths).toContain("/api/queue"));
  });
});

describe("the connection pill", () => {
  const sshDown: Stand = { connections: [PERSONAL], instances: { personal: { queueFails: { status: 502, error: "cannot reach personal: ssh: Permission denied" } } } };

  it("reads Unreachable · retrying when an SSH instance cannot be reached", async () => {
    await shellOn("tickets", sshDown);
    await waitFor(() => expect(textOf(pill())).toContain("Unreachable · retrying"));
  });

  it("reads Connected when the instance answers", async () => {
    await shellOn("tickets");
    await waitFor(() => expect(textOf(pill())).toBe("Connected"));
  });

  it("reads Connected while the queue is still loading", async () => {
    render(<ShellProvider fetchWith={standFetch({})}><ShellFrame page="tickets"><div /></ShellFrame></ShellProvider>);
    expect(textOf(pill())).toBe("Connected");
  });

  it("reads Connected when a local instance fails, because Unreachable is only for SSH", async () => {
    const { fetchWith } = await shellOn("runs", { instances: { here: { queueFails: { status: 500, error: "boom" } } } });
    await waitFor(() => expect(fetchWith.paths).toContain("/c/here/api/queue"));
    await waitFor(() => expect(textOf(screen.getByRole("alert"))).toContain("boom"));
    expect(textOf(pill())).toBe("Connected");
  });

  it("is a status the pill's text sits in, with the dot beside the words", async () => {
    await shellOn("tickets");
    expect(pill().textContent).toBe("Connected");
  });
});

describe("the main navigation", () => {
  const pages: readonly (readonly [Page, readonly string[]])[] = [
    ["tickets", ["Tickets"]], ["runs", ["Runs"]], ["run", ["Runs"]], ["outcomes", ["Outcomes"]], ["lessons", ["Lessons"]],
    ["models", ["Models", "Settings"]], ["workers", ["Workers", "Settings"]], ["machine", ["Machine", "Settings"]], ["plugins", ["Plugins", "Settings"]],
  ];

  /** The text of every link the sidebar marks as the current page, count badges dropped. */
  const currentItems = async (): Promise<string[]> => within(sidebar()).getAllByRole("link").filter((link) => !inTopBar(link) && link.getAttribute("aria-current") === "page").map((link) => textOf(link).replace(/\d+$/, ""));

  it.each(pages)("marks the active items on %s", async (page, items) => {
    await shellOn(page);
    expect((await currentItems()).sort()).toEqual([...items].sort());
  });

  it("links Tickets, Runs, Outcomes, Lessons and Settings to their routes", async () => {
    await shellOn("tickets");
    expect(sidebarLink(/Tickets/).getAttribute("href")).toBe("/tickets");
    expect(sidebarLink(/Runs/).getAttribute("href")).toBe("/runs");
    expect(sidebarLink("Outcomes").getAttribute("href")).toBe("/outcomes");
    expect(sidebarLink("Lessons").getAttribute("href")).toBe("/lessons");
    expect(sidebarLink("Settings").getAttribute("href")).toBe("/settings/models");
  });

  it("shows the number of runs running beside Runs", async () => {
    await shellOn("tickets", { fallback: { queue: queueOf("running", "queued", "running", "running") } });
    await waitFor(() => expect(textOf(sidebarLink(/Runs/))).toContain("3"));
  });

  it("hides the Runs badge when nothing is running", async () => {
    await shellOn("runs", { fallback: { queue: queueOf("queued", "finished") } });
    await screen.findByText("The queue was read.");
    expect(textOf(sidebarLink(/Runs/))).toBe("Runs");
  });

  it("leaves both counts blank while their reads are loading", () => {
    render(<ShellProvider fetchWith={standFetch({})}><ShellFrame page="tickets"><div /></ShellFrame></ShellProvider>);
    expect(sidebarLink(/Tickets/).textContent).toBe("Tickets");
    expect(sidebarLink(/Runs/).textContent).toBe("Runs");
  });
});

describe("the Settings sub-nav", () => {
  it.each([["models", "Models"], ["workers", "Workers"], ["machine", "Machine"], ["plugins", "Plugins"]] as const)("lists the four sections and marks %s", async (page, label) => {
    await shellOn(page);
    const nav = within(screen.getByRole("navigation", { name: "Settings sections" }));
    expect(nav.getAllByRole("link").map((link) => link.textContent)).toEqual(["Models", "Workers", "Machine", "Plugins"]);
    expect(nav.getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page").map((link) => link.textContent)).toEqual([label]);
    expect(nav.getByRole("link", { name: label }).getAttribute("href")).toBe(`/settings/${page}`);
  });

  it("is not drawn on Tickets, Runs or a run", async () => {
    for (const page of ["tickets", "runs", "run"] as const) await expectNoSubNav(page);
  });

  async function expectNoSubNav(page: Parameters<typeof shellOn>[0]): Promise<void> {
    const { unmount } = await shellOn(page);
    expect(screen.queryByRole("navigation", { name: "Settings sections" })).toBeNull();
    unmount();
  }
});

describe("projects and goals", () => {
  const tickets = [
    ticket({ key: "A11-1", project: "a11ign", goals: ["Fleet"] }), ticket({ key: "A11-2", project: "a11ign", goals: ["Fleet"] }), ticket({ key: "A11-3", project: "a11ign", goals: ["Clean boundaries"] }),
    ticket({ key: "A11-4", project: "a11ign" }), ticket({ key: "A11-5", project: "agent-org", goals: ["Fleet"] }),
    ticket({ key: "A11-6", project: "agent-org", assignee: OTHER }), ticket({ key: "A11-7", project: null }),
  ];
  const stand: Stand = { fallback: { tickets }, instances: { here: { tickets } } };
  const group = (name: string) => within(screen.getByText(name).parentElement as HTMLElement);
  const rows = (name: string) => group(name).queryAllByRole("button").map((button) => button.textContent);

  it("lists the projects of the tickets assigned to you, most first, with the first pressed", async () => {
    await shellOn("tickets", stand);
    await waitFor(() => expect(rows("Projects")).toEqual(["a11ign4", "(no project)1", "agent-org1"]));
    expect(group("Projects").getByRole("button", { name: /^a11ign/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("counts the chosen project's tickets in the Tickets item and in All goals", async () => {
    await shellOn("tickets", stand);
    await waitFor(() => expect(textOf(mainNav().getByRole("link", { name: /Tickets/ }))).toContain("4"));
    expect(rows("Goals")).toEqual(["All goals4", "Fleet2", "Clean boundaries1", "(no Goal)1"]);
  });

  it("presses the goal chosen, and presses All goals again when the project changes to one without it", async () => {
    await shellOn("tickets", stand);
    await waitFor(() => expect(rows("Goals")).toHaveLength(4));
    fireEvent.click(group("Goals").getByRole("button", { name: /^Clean boundaries/ }));
    expect(group("Goals").getByRole("button", { name: /^Clean boundaries/ }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(group("Projects").getByRole("button", { name: /^agent-org/ }));
    expect(rows("Goals")).toEqual(["All goals1", "Fleet1"]);
    expect(group("Goals").getByRole("button", { name: /^All goals/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("remembers a project under ticket-mode.project and opens on it", async () => {
    const { unmount } = await shellOn("tickets", stand);
    await waitFor(() => expect(rows("Projects")).toHaveLength(3));
    fireEvent.click(group("Projects").getByRole("button", { name: /^agent-org/ }));
    expect(JSON.parse(localStorage.getItem("ticket-mode.project") ?? "[]")).toEqual(["agent-org"]);
    unmount();
    await shellOn("tickets", stand);
    await waitFor(() => expect(group("Projects").getByRole("button", { name: /^agent-org/ }).getAttribute("aria-pressed")).toBe("true"));
  });

  it("is the boards' skeleton while the tickets load", () => {
    render(<ShellProvider fetchWith={standFetch(stand)}><ShellFrame page="tickets"><div /></ShellFrame></ShellProvider>);
    expect(within(sidebar()).getByRole("status", { name: "Loading projects and goals" }).getAttribute("aria-busy")).toBe("true");
  });

  it("keeps both headings with no tickets: Projects lists nothing and Goals lists All goals at 0", async () => {
    await shellOn("tickets", { fallback: { tickets: [] } });
    await waitFor(() => expect(rows("Goals")).toEqual(["All goals0"]));
    expect(rows("Projects")).toEqual([]);
    expect(textOf(mainNav().getByRole("link", { name: /Tickets/ }))).toMatch(/^Tickets0$/);
  });

  it("claims no count and lists nothing when the tickets could not be read at all, and the page says why", async () => {
    await shellOn("tickets", { fallback: { ticketsFail: { status: 500, error: "tracker refused" } } });
    await waitFor(() => expect(textOf(screen.getByRole("alert"))).toContain("tracker refused"));
    expect(textOf(mainNav().getByRole("link", { name: /Tickets/ }))).toBe("Tickets");
    expect(screen.queryByText("Projects")).toBeNull();
    expect(screen.queryByText("Goals")).toBeNull();
    expect(within(sidebar()).queryByRole("status", { name: "Loading projects and goals" })).toBeNull();
  });

  it("shows a config that cannot be read as the Tickets page's failure, and no tickets from outside the default scope", async () => {
    await shellOn("tickets", { fallback: { tickets, configFail: { status: 500, error: "no config" } } });
    await waitFor(() => expect(textOf(screen.getByRole("alert"))).toContain("no config"));
    expect(textOf(mainNav().getByRole("link", { name: /Tickets/ }))).toBe("Tickets");
    expect(screen.queryByText("Projects")).toBeNull();
  });

  it("is not drawn on the other pages", async () => {
    await shellOn("runs", stand);
    expect(screen.queryByText("Projects")).toBeNull();
  });
});

describe("the sidebar's order", () => {
  it("runs the mark and its bell, the switcher, the pill, Tickets, Runs, Outcomes, Lessons, Projects, Goals, then Settings", async () => {
    await shellOn("tickets", { fallback: { tickets: [ticket({ key: "A11-1", goals: ["Fleet"] })] } });
    await within(sidebar()).findByRole("button", { name: /Fleet/ });
    const focusable = [...sidebar().querySelectorAll<HTMLElement>("select, a, button")].filter((element) => !inTopBar(element)).map((element) => element.tagName === "SELECT" ? "select" : element.getAttribute("aria-label") ?? element.textContent);
    expect(focusable).toEqual(["Notifications, 0", "select", "Tickets1", "Runs", "Outcomes", "Lessons", "a11ign1", "All goals1", "Fleet1", "Settings"]);
  });

  it("is an aside named Atomaut that holds the Main navigation", async () => {
    await shellOn("tickets");
    expect(sidebar().contains(sidebarNav())).toBe(true);
    expect(screen.getByRole("main")).toBeTruthy();
  });
});

describe("the top bar's mark and tabs (A11-427)", () => {
  it("come first in the sidebar, so at 1024px and below the bar's focus order is the mark, the tabs, then the bell, the switcher and the search", async () => {
    await shellOn("tickets", { fallback: { tickets: [ticket({ key: "A11-1" })] } });
    const focusable = [...sidebar().querySelectorAll<HTMLElement>("select, a, button")].map((element) => element.tagName === "SELECT" ? "select" : element.getAttribute("aria-label") ?? element.textContent);
    expect(focusable.slice(0, 6)).toEqual(["Atomaut, Tickets", "Tickets", "Runs", "Settings", "Notifications, 0", "select"]);
  });

  it.each([["tickets", "Tickets"], ["runs", "Runs"], ["run", "Runs"], ["workers", "Settings"], ["plugins", "Settings"]] as const)("marks the tab of %s", async (page, label) => {
    await shellOn(page);
    expect(tabs().getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page").map((link) => textOf(link).replace(/\d+$/, ""))).toEqual([label]);
  });

  it("links the mark to Tickets, and the tabs to Tickets, Runs and Settings", async () => {
    await shellOn("runs");
    expect(screen.getByRole("link", { name: "Atomaut, Tickets" }).getAttribute("href")).toBe("/tickets");
    expect(tabs().getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/tickets", "/runs", "/settings/models"]);
  });

  it("puts the number of runs running on the Runs tab, and nothing while none runs", async () => {
    const { unmount } = await shellOn("tickets", { fallback: { queue: queueOf("running", "queued", "running", "running") } });
    await waitFor(() => expect(textOf(tabs().getByRole("link", { name: /Runs/ }))).toBe("Runs3"));
    unmount();
    await shellOn("runs", { fallback: { queue: queueOf("queued", "finished") } });
    await screen.findByText("The queue was read.");
    expect(textOf(tabs().getByRole("link", { name: /Runs/ }))).toBe("Runs");
  });
});

const REFUSAL = "cannot reach personal over SSH: agents: Permission denied (publickey).";

const probeOn = (stand: Stand) => {
  const fetchWith = standFetch(stand);
  render(<ShellProvider fetchWith={fetchWith}><ShellFrame page="runs"><Probe /></ShellFrame></ShellProvider>);
  return fetchWith;
};
/** Shows what a page reads of the shell, and a button for Check now. */
function Probe() {
  const { unreachable, reconnected, checkNow } = useShell();
  return <div><output aria-label="unreachable">{unreachable ?? "none"}</output><output aria-label="reconnected">{String(reconnected)}</output><button type="button" onClick={checkNow}>Check now</button></div>;
}
const value = (name: string) => textOf(screen.getByLabelText(name));
const refocus = () => act(async () => { window.dispatchEvent(new Event("focus")); });

/** The probe on an SSH remote that answers, and then goes down and is noticed. */
async function droppedRemote() {
  history.replaceState(null, "", "/runs?connection=personal");
  const { link, stand } = sshInstance();
  const fetchWith = probeOn(stand);
  await waitFor(() => expect(value("unreachable")).toBe("none"));
  link.down = true;
  await refocus();
  await waitFor(() => expect(value("unreachable")).toBe(REFUSAL));
  return { link, fetchWith };
}

/** An SSH instance whose queue read, and tickets read when `reads` is set, fail while it is down. */
function sshInstance() {
  const link = { down: false, tickets: [ticket({ key: "A11-1" })] };
  const instance: InstanceAnswers = {
    get tickets() { return link.tickets; },
    get queueFails() { return link.down ? { status: 502, error: REFUSAL } : undefined; },
  };
  return { link, stand: { connections: [PERSONAL], instances: { personal: instance } } satisfies Stand };
}

describe("the shell's unreachable state, which every page can use (A11-195)", () => {
  it("holds the backend's sentence once an SSH remote's queue read finds it unreachable, and null before", async () => {
    await droppedRemote();
    expect(value("reconnected")).toBe("false");
  });

  it("holds the sentence of a tickets read that is unreachable when the page opens", async () => {
    history.replaceState(null, "", "/runs?connection=personal");
    probeOn({ connections: [PERSONAL], instances: { personal: { ticketsFail: { status: 502, error: REFUSAL } } } });
    await waitFor(() => expect(value("unreachable")).toBe(REFUSAL));
  });
});

describe("the shell's unreachable state: what else it covers (A11-195)", () => {
  it("holds the sentence of a config read that is unreachable while the queue and the tickets answer", async () => {
    history.replaceState(null, "", "/runs?connection=personal");
    probeOn({ connections: [PERSONAL], instances: { personal: { configFail: { status: 502, error: REFUSAL } } } });
    await waitFor(() => expect(value("unreachable")).toBe(REFUSAL));
  });

  it("reads the parents only from a tickets read that answered, so they are read once the connection is back and not from the last known tickets", async () => {
    history.replaceState(null, "", "/runs?connection=personal");
    const link = { down: true };
    const kept = { value: [ticket({ key: "A11-1" })], readAt: "2026-10-24T10:00:00.000Z" };
    const instance: InstanceAnswers = {
      get ticketsFail() { return link.down ? { status: 502, error: REFUSAL, lastKnown: kept } : undefined; },
      get queueFails() { return link.down ? { status: 502, error: REFUSAL } : undefined; },
    };
    const fetchWith = probeOn({ connections: [PERSONAL], instances: { personal: instance } });
    await waitFor(() => expect(value("unreachable")).toBe(REFUSAL));
    await new Promise((done) => setTimeout(done, 50));
    expect(fetchWith.paths).not.toContain("/c/personal/api/parents");
    link.down = false;
    fireEvent.click(screen.getByRole("button", { name: "Check now" }));
    await waitFor(() => expect(fetchWith.paths).toContain("/c/personal/api/parents"));
  });

  it("is null for a local connection whose reads fail, and for an https one", async () => {
    for (const connection of [HERE, WORK]) await expectNeverUnreachable(connection);
  });

  async function expectNeverUnreachable(connection: typeof HERE): Promise<void> {
    history.replaceState(null, "", `/runs?connection=${connection.name}`);
    const fetchWith = probeOn({ connections: [connection], instances: { [connection.name]: { queueFails: { status: 502, error: REFUSAL }, ticketsFail: { status: 502, error: REFUSAL } } } });
    await waitFor(() => expect(fetchWith.paths).toContain(`/c/${connection.name}/api/queue`));
    await refocus();
    expect(value("unreachable")).toBe("none");
    document.body.innerHTML = "";
  }

  it("reads the tickets and the config again when the connection answers again, and says it is reconnected; Check now is what asks", async () => {
    const { link, fetchWith } = await droppedRemote();
    const reads = (path: string) => fetchWith.paths.filter((read) => read === path).length;
    const before = { tickets: reads("/c/personal/api/tickets"), config: reads("/c/personal/api/config") };
    link.down = false;
    link.tickets = [ticket({ key: "A11-1" }), ticket({ key: "A11-2" })];
    fireEvent.click(screen.getByRole("button", { name: "Check now" }));
    await waitFor(() => expect(value("unreachable")).toBe("none"));
    await waitFor(() => expect(reads("/c/personal/api/tickets")).toBe(before.tickets + 1));
    expect(reads("/c/personal/api/config")).toBe(before.config + 1);
    expect(value("reconnected")).toBe("true");
  });
});
