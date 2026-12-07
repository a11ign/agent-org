// @ts-check
// module: `agent-org mcp`'s one way to the board (A11-467) -- the running instance's own HTTP API, with its key, and its page's own route that mints a pairing code (A11-480)
//
// NO SECOND SOURCE OF TRUTH. The server keeps no state and reads no file of the board's but two: the host file, for the instance's ports, its board's and its page's (`readTicketSettings`, as `ticket:remote-info` reads it), and the key, from its
// mode-600 file (`readBoardKey`, which refuses a file another user owns or can read). Every answer is a call to the instance, sent as a script on this machine sends one: to 127.0.0.1, with the key in `x-ticket-token`
// (`server.ts`'s header comment). It never reads `queue.json`, the journal or the tracker itself.
//
// A REFUSAL IS THE BOARD'S OWN SENTENCE. A route that says no answers `{ error }` with a 4xx or 5xx; that sentence is what the tool answers, never a rewording, so an agent reads the reason the page would show.
import { boardKeyPath, readBoardKey } from "../ticket-mode/board-key.ts";
import { readTicketSettings } from "../ticket-mode/settings.ts";
import { BoardUnreachable } from "./board-unreachable.ts";

export { BoardUnreachable };

/** A call the board answered with an error: its status and its own sentence. */
export class BoardRefusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** How long a read may take, when it is not {@link CALL_MS}: the doctor's read waits for the doctor, which takes minutes (A11-504). */
export type ReadOptions = Readonly<{ timeoutMs?: number }>;

/** What the tools ask of the board: a read, and a write with a JSON body. Each answers the route's JSON, or throws {@link BoardRefusal} or {@link BoardUnreachable}. */
export type BoardClient = Readonly<{
  read(path: string, options?: ReadOptions): Promise<unknown>;
  send(path: string, body: Readonly<Record<string, unknown>>): Promise<unknown>;
}>;

/** How long one call may take before it is given up as not answering, unless the read names its own. */
export const CALL_MS = 20_000;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Which of this machine's services a client calls, in the words its unreachable sentence uses: what it is, and the command that runs it. */
export type Service = Readonly<{ what: string; command: string }>;

/** The board's API, `ticket:serve`: every tool's service but `pair_code`'s. */
export const BOARD_SERVICE: Service = { what: "the board", command: "agent-org ticket:serve" };

/** The board's page, `ticket:ui` (A11-480): the one service that mints a code that pairs a browser with the page, and holds it. */
export const PAGE_SERVICE: Service = { what: "the board's page", command: "agent-org ticket:ui" };

/** How a client calls: through `request` (fetch, or a test's), to `service` (the board's API unless named). */
export type ClientOptions = Readonly<{ request?: Fetch; service?: Service }>;

/** The clients this machine's instance is called through, each with the same key: its board's API, and its page (A11-480). */
export type BoardClients = Readonly<{ board: BoardClient; page: BoardClient }>;

/** The clients of this machine's instance: their ports from the host file, the key from its file. THROWS the reader's own sentence when either cannot be read. */
export function readBoardClients(env: Record<string, string | undefined> = process.env): BoardClients {
  const settings = readTicketSettings(env);
  const key = readBoardKey(boardKeyPath(settings.stateDir));
  return { board: boardClientOf(settings.port, key), page: boardClientOf(settings.uiPort, key, { service: PAGE_SERVICE }) };
}

/** A client of the instance's service on `port` that sends `key`, as `options` say. */
export function boardClientOf(port: number, key: string, { request = fetch, service = BOARD_SERVICE }: ClientOptions = {}): BoardClient {
  const base = `http://127.0.0.1:${port}`;
  async function call(method: "GET" | "POST", path: string, body?: Readonly<Record<string, unknown>>, timeoutMs: number = CALL_MS): Promise<unknown> {
    const response = await responseOrUnreachable(() => request(`${base}${path}`, {
      method, signal: AbortSignal.timeout(timeoutMs),
      headers: { "x-ticket-token": key, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }), { service, base });
    if (!response.ok) throw await refusalOf(response);
    return response.json();
  }
  return { read: (path, options) => call("GET", path, undefined, options?.timeoutMs), send: (path, body) => call("POST", path, body) };
}

/** What `send` answers; THROWS {@link BoardUnreachable}, naming the `service` at `base`, when it gets no response. */
async function responseOrUnreachable(send: () => Promise<Response>, { service, base }: Readonly<{ service: Service; base: string }>): Promise<Response> {
  try {
    return await send();
  } catch (error) {
    const cause = (error as { cause?: { code?: string } })?.cause?.code ?? (error as Error)?.message ?? String(error);
    throw new BoardUnreachable(`${service.what} at ${base} is not answering (${cause}): is ${service.command} running?`);
  }
}

/** The sentence a failed response carries: its `error`, else its text, else its status. */
async function refusalOf(response: Response): Promise<BoardRefusal> {
  const text = await response.text().catch(() => "");
  const said = errorSentenceOf(text);
  return new BoardRefusal(response.status, said === "" ? `the board answered ${response.status}` : said);
}

/** The `error` string of a JSON body; any other `text`, JSON or not, is the reason as it came, trimmed. PURE. */
function errorSentenceOf(text: string): string {
  try {
    const parsed = JSON.parse(text) as { error?: unknown };
    return typeof parsed?.error === "string" ? parsed.error : text.trim();
  } catch {
    return text.trim();
  }
}

/** The sentence an agent is answered with for a call that failed: the board's own, or why it was not reached. */
export const failureText = (error: unknown): string => String((error as Error)?.message ?? error);
