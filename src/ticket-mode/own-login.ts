// @ts-check
import type { CodeHost } from "../plugins/contracts/code-host.ts";

/** The workers' own login, read once: feedback it wrote is the worker's own, never a reason for another round. A read that answered null is tried again by the next {@link OwnLogin.readOnce}. */
export class OwnLogin {
  #login: string | null = null;

  /** The login read so far, or null while none has been read. */
  get value(): string | null {
    return this.#login;
  }

  /** Keeps `login` as read: for the pool steps that still read the code host themselves. */
  set value(login: string | null) {
    this.#login = login;
  }

  /** The login, read from `codeHost` only while none is kept. */
  async readOnce(codeHost: Pick<CodeHost, "readOwnLogin">): Promise<string | null> {
    this.#login ??= await codeHost.readOwnLogin();
    return this.#login;
  }
}
