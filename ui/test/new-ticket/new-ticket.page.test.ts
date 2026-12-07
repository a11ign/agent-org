import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { captureName } from "../../../src/ticket-mode/capture.ts";
import { serveInstance, type Asked } from "../instance-routes.ts";
import { overflowProblem, SCREENS } from "../screenshots.ts";
import { launchBrowser, startSite, UI_ROOT, type Site } from "../site.ts";
import { REQUEST, RUNS, writingStand, type Run, type Writing } from "./new-ticket-stand.ts";

let site: Site;
let browser: Browser;
beforeAll(async () => {
  site = await startSite();
  browser = await launchBrowser();
});
afterAll(async () => {
  await browser?.close();
  await site?.stop();
});

/** Where the screenshots go, beside the page's checks: this page's own folder. */
const CAPTURES = join(UI_ROOT, "captures", "new-ticket");
const TICKETS = "/tickets";

type Opened = Readonly<{ page: Page; asked: Asked; context: BrowserContext; view: { runs: Run[] } }>;

const dialog = (page: Page) => page.getByRole("dialog", { name: "New ticket" });
const request = (page: Page) => dialog(page).getByLabel("What is the ticket for?");
const write = (page: Page) => dialog(page).getByRole("button", { name: /^(Write ticket|Sending…)$/ });
const posted = (asked: Asked) => asked.requests.filter(({ method, path }) => method === "POST" && path.endsWith("/api/writer")).map(({ body }) => body);

/** Opens the dialog, writes the request, and sets Manual placement's choices by their labels. */
async function fillManual(page: Page, choices: Readonly<Record<string, string>>): Promise<void> {
  await openDialog(page);
  await request(page).fill(REQUEST);
  await dialog(page).getByRole("radio", { name: "Manual" }).click();
  for (const [label, value] of Object.entries(choices)) {
    const field = dialog(page).getByLabel(new RegExp(`^${label}`));
    await (label === "Parent" ? field.fill(value) : field.selectOption(value));
  }
}

async function openDialog(page: Page): Promise<void> {
  await page.getByRole("button", { name: "New ticket" }).click();
  await dialog(page).waitFor();
}

describe("the dialog, in Chromium", () => {
  it("opens from New ticket, takes the focus in, and closes on Escape with the focus back on the button", async () => {
    const { page, context } = await open();
    await openDialog(page);
    expect(await request(page).evaluate((element) => element === document.activeElement)).toBe(true);
    await page.keyboard.press("Escape");
    expect(await dialog(page).count()).toBe(0);
    expect(await page.getByRole("button", { name: "New ticket" }).evaluate((element) => element === document.activeElement)).toBe(true);
    await context.close();
  });

  it("places a ticket manually end to end: the five choices are posted as given and the request is in the strip", async () => {
    const { page, asked, context } = await open({ post: "accepting" });
    await fillManual(page, { Project: "agent-org", Repository: "a11ign", Goal: "Fleet", Priority: "low", Parent: "A11-24" });
    await write(page).click();
    const strip = page.getByRole("region", { name: "New ticket request" });
    await strip.waitFor();
    expect(await dialog(page).count()).toBe(0);
    expect(posted(asked)).toEqual([{ request: REQUEST, mode: "quick", placement: "manual", project: "agent-org", repo: "a11ign", goal: "Fleet", priority: "low", parent: "A11-24" }]);
    expect(await strip.locator(".run-label").textContent()).toBe("Queued");
    await context.close();
  });

  it("is refused: the server's sentence, 'Your request is still here.', and everything entered kept", async () => {
    const sentence = "this machine names no tickets.writer, so it writes no tickets: name one in the host file";
    const { page, context } = await open({ post: () => ({ status: 400, error: sentence }) });
    await fillManual(page, { Project: "agent-org" });
    await write(page).click();
    const alert = dialog(page).getByRole("alert");
    await alert.waitFor();
    expect(await alert.textContent()).toBe(`Not sent. ${sentence}. Your request is still here.`);
    expect(await request(page).inputValue()).toBe(REQUEST);
    expect(await dialog(page).getByLabel("Project").inputValue()).toBe("agent-org");
    await context.close();
  });
});

/** What a board draws: the page it is on, and what the page does after it has opened to reach the state. */
type Board = Readonly<{ name: string; file: string; writing?: Writing; hold?: boolean; drive: (page: Page) => Promise<void> }>;

const fillRequest = async (page: Page) => {
  await openDialog(page);
  await request(page).fill(REQUEST);
};
const stripShows = (label: string) => (page: Page) => page.getByRole("region", { name: "New ticket request" }).getByText(label, { exact: true }).waitFor();

const BOARDS: readonly Board[] = [
  { name: "AtomautNewTicket", file: "form", drive: fillRequest },
  { name: "AtomautNewTicketSubmitting", file: "submitting", hold: true, writing: { post: "accepting" }, drive: async (page) => { await fillRequest(page); await write(page).click(); await write(page).getByText("Sending…").waitFor(); } },
  {
    name: "AtomautNewTicketError", file: "error", writing: { post: () => ({ status: 400, error: "this machine names no tickets.writer, so it writes no tickets: name one in the host file" }) },
    drive: async (page) => { await fillRequest(page); await write(page).click(); await dialog(page).getByRole("alert").waitFor(); },
  },
  { name: "AtomautNewTicketNoTerminal", file: "noterminal", writing: { config: { writerGrill: false } }, drive: fillRequest },
  { name: "AtomautNewTicketManual", file: "manual", drive: async (page) => { await fillRequest(page); await dialog(page).getByRole("radio", { name: "Manual" }).click(); } },
  { name: "AtomautNewTicketQueued", file: "queued", writing: { runs: [RUNS.queued] }, drive: stripShows("Queued") },
  { name: "AtomautNewTicketWriting", file: "writing", writing: { runs: [RUNS.writing] }, drive: stripShows("Writing") },
  { name: "AtomautNewTicketWaiting", file: "waiting", writing: { runs: [RUNS.waiting] }, drive: stripShows("Waiting for you") },
];

/** One board at one screen: driven to its state, measured for horizontal overflow, and written as `new-ticket-<board>-<W>x<H>.png` in this page's captures. */
async function assertFitsThenCapture(board: Board, screen: (typeof SCREENS)[number]): Promise<void> {
  const { page, context } = await open(board.writing, screen.width, { hold: board.hold });
  try {
    await driveThenAssertFitsAndCapture(page, board, screen);
  } finally {
    await context.close();
  }
}

async function driveThenAssertFitsAndCapture(page: Page, board: Board, screen: (typeof SCREENS)[number]): Promise<void> {
  await board.drive(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(overflowProblem({ route: `${board.name}`, width: screen.width, scrollWidth, clientWidth })).toBeNull();
  const box = (await dialog(page).count()) === 0 ? null : await dialog(page).boundingBox();
  if (box !== null) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(screen.width);
  }
  mkdirSync(CAPTURES, { recursive: true });
  writeFileSync(join(CAPTURES, captureName(`new-ticket-${board.file}`, screen)), await page.screenshot({ fullPage: true }));
}

/** The Tickets page at `screen`'s width over a machine that writes tickets, with Backlog open as the boards draw it. `hold` leaves a post to /api/writer unanswered. */
async function open(writing: Writing = {}, width = 1440, { hold = false }: { hold?: boolean } = {}): Promise<Opened> {
  const stand = writingStand(writing);
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => localStorage.setItem("ticket-mode.open", '["Backlog"]'));
  const asked = await serveInstance(context, { stand });
  if (hold) await context.route("**/api/writer", (route) => (route.request().method() === "POST" ? undefined : route.fallback()));
  const page = await context.newPage();
  await page.goto(`${site.origin}${TICKETS}`);
  await page.locator(".row").first().waitFor();
  return { page, asked, context, view: stand.view };
}

describe("the eight boards fit at 1440px and at 390px", () => {
  it.each(BOARDS)("$name", async (board) => {
    for (const screen of SCREENS) await assertFitsThenCapture(board, screen);
  });
});

/*
 * Queue after writing (A11-420): on a touch screen 390 px wide, "After writing"'s two choices, the Queue pill and a notification's "Queue them" are each at least 44 by 44 px, with a
 * visible focus ring, and the page does not scroll sideways.
 */
describe("Queue after writing on a touch screen 390px wide", () => {
  const QUEUE_AFTER = { model: "sonnet", effort: "high", plan: true };
  const NOT_QUEUED = { ...RUNS.done, queueAfter: QUEUE_AFTER, afterWriting: { notQueued: "Written, but not queued: could not add them to the queue: fetch failed. They are in the backlog." } } as Run;

  /** The page on a 390 px touch screen. */
  async function onTouch(writing: Writing): Promise<Readonly<{ page: Page; context: BrowserContext }>> {
    const stand = writingStand(writing);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    await context.addInitScript(() => localStorage.setItem("ticket-mode.open", '["Backlog"]'));
    await serveInstance(context, { stand });
    const page = await context.newPage();
    await page.goto(`${site.origin}${TICKETS}`);
    await page.locator(".row").first().waitFor();
    return { page, context };
  }

  async function assertQueueControlsAreTappable(page: Page): Promise<void> {
    await openDialog(page);
    await dialog(page).getByRole("radio", { name: "Queue them" }).tap();
    const targets = ['[aria-label="After writing"] [role=radio] >> nth=0', '[aria-label="After writing"] [role=radio] >> nth=1', ".nt-queue-pill"];
    for (const target of await measured(page, targets)) expect(target).toEqual({ selector: target.selector, width: true, height: true, ring: true });
  }

  async function assertQueueThemIsTappable(page: Page): Promise<void> {
    await page.getByRole("button", { name: /^Notifications, 1$/ }).tap();
    const [target] = await measured(page, [".notification-queue-them"]);
    expect(target).toEqual({ selector: ".notification-queue-them", width: true, height: true, ring: true });
  }

  /** Each target's size, and whether focusing it from the keyboard draws an outline, one after the other, since each moves the focus. */
  async function measured(page: Page, selectors: readonly string[]) {
    const seen = [];
    for (const selector of selectors) seen.push(await measuredTarget(page, selector));
    return seen;
  }

  async function measuredTarget(page: Page, selector: string) {
    const target = page.locator(selector).first();
    const box = await target.boundingBox();
    // The focus is moved onto it with Tab, as a keyboard moves it, which is what draws the ring: at most 40 presses.
    for (let press = 0; press < 40 && !(await target.evaluate((element) => element === document.activeElement)); press += 1) await page.keyboard.press("Tab");
    const ring = await target.evaluate((element) => { const style = getComputedStyle(element); return style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0; });
    return { selector, width: Math.round(box?.width ?? 0) >= 44, height: Math.round(box?.height ?? 0) >= 44, ring };
  }

  const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

  it("the segmented control and the Queue pill", async () => {
    const { page, context } = await onTouch({});
    try {
      await assertQueueControlsAreTappable(page);
      await assertNoSideScrollThenCapture(page, "new-ticket-queue-after-writing-390x844.png");
    } finally {
      await context.close();
    }
  });

  it("a notification's Queue them", async () => {
    const { page, context } = await onTouch({ runs: [NOT_QUEUED] });
    try {
      await assertQueueThemIsTappable(page);
      await assertNoSideScrollThenCapture(page, "new-ticket-not-queued-390x844.png");
    } finally {
      await context.close();
    }
  });

  async function assertNoSideScrollThenCapture(page: Page, file: string): Promise<void> {
    expect(await noSideScroll(page)).toBe(true);
    mkdirSync(CAPTURES, { recursive: true });
    writeFileSync(join(CAPTURES, file), await page.screenshot({ fullPage: true }));
  }
});
