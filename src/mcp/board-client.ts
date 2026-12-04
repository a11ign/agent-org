// @ts-check
// module: `agent-org mcp`'s one way to the board (A11-467) -- the running instance's own HTTP API, with its key
//
// NO SECOND SOURCE OF TRUTH. The server keeps no state and reads no file of the board's but two: the host file, for the instance's port (`readTicketSettings`, as `ticket:remote-info` reads it), and the key, from its
// mode-600 file (`readBoardKey`, which refuses a file another user owns or can read). Every answer is a call to the instance, sent as a script on this machine sends one: to 127.0.0.1, with the key in `x-ticket-token`
// (`server.ts`'s header comment). It never reads `queue.json`, the journal or the tracker itself.
//
// A REFUSAL IS THE BOARD'S OWN SENTENCE. A route that says no answers `{ error }` with a 4xx or 5xx; that sentence is what the tool answers, never a rewording, so an agent reads the reason the page would show.
import { boardKeyPath, readBoardKey } from "../ticket-mode/board-key.ts";
import { readTicketSettings } from "../ticket-mode/settings.ts";

/** A call the board answered with an error: its status and its own sentence. */
export class BoardRefusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** A call that never reached the board, or that it did not answer in time: why, with the address. */
export class BoardUnreachable extends Error {}

/** What the tools ask of the board: a read, and a write with a JSON body. Each answers the route's JSON, or throws {@link BoardRefusal} or {@link BoardUnreachable}. */
export type BoardClient = Readonly<{
  read(path: string): Promise<unknown>;
  send(path: string, body: Readonly<Record<string, unknown>>): Promise<unknown>;
}>;

/** How long one call may take before it is given up as not answering. */
const CALL_MS = 20_000;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** The sentence a failed response carries: its `error`, else its text, else its status. */
async function refusalOf(response: Response): Promise<BoardRefusal> {
  const text = await response.text().catch(() => "");
  let said = text.trim();
  try {
    const parsed = JSON.parse(text) as { error?: unknown };
    if (typeof parsed?.error === "string") said = parsed.error;
  } catch {
    // Not JSON: the text as it came is the reason.
  }
  return new BoardRefusal(response.status, said === "" ? `the board answered ${response.status}` : said);
}

/** A client of the instance on `port` that sends `key`, through `request` (fetch, or a test's). */
export function boardClientOf(port: number, key: string, request: Fetch = fetch): BoardClient {
  const base = `http://127.0.0.1:${port}`;
  async function call(method: "GET" | "POST", path: string, body?: Readonly<Record<string, unknown>>): Promise<unknown> {
    let response: Response;
    try {
      response = await request(`${base}${path}`, {
        method, signal: AbortSignal.timeout(CALL_MS),
        headers: { "x-ticket-token": key, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (error) {
      const cause = (error as { cause?: { code?: string } })?.cause?.code ?? (error as Error)?.message ?? String(error);
      throw new BoardUnreachable(`the board at ${base} is not answering (${cause}): is agent-org ticket:serve running?`);
    }
    if (!response.ok) throw await refusalOf(response);
    return response.json();
  }
  return { read: (path) => call("GET", path), send: (path, body) => call("POST", path, body) };
}

/** The client of this machine's instance: its port from the host file, its key from its file. THROWS the reader's own sentence when either cannot be read. */
export function readBoardClient(env: Record<string, string | undefined> = process.env): BoardClient {
  const settings = readTicketSettings(env);
  return boardClientOf(settings.port, readBoardKey(boardKeyPath(settings.stateDir)));
}

/** The sentence an agent is answered with for a call that failed: the board's own, or why it was not reached. */
export const failureText = (error: unknown): string => String((error as Error)?.message ?? error);
