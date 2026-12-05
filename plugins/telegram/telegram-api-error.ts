/** Telegram refused a call, or answered one in a shape the provider cannot read. `status` is the HTTP status, when there was one. */
export class TelegramApiError extends Error {
  declare status?: number;
  /** `message` is already scrubbed; `status` is the HTTP status Telegram answered with, when there was one. */
  constructor(message: string, { status }: { status?: number; } = {}) {
    super(message);
    this.name = "TelegramApiError";
    this.status = status;
  }
}
