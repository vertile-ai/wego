/** A stable refusal returned to the caller; routes answer with `status` and the machine-readable `code`. */
export class ActionDeniedError<Context = unknown> extends Error {
  readonly status: number;
  readonly code: string;
  readonly context?: Context;

  constructor(code: string, message: string, context?: Context, status = 409) {
    super(message);
    this.name = "ActionDeniedError";
    this.status = status;
    this.code = code;
    this.context = context;
  }
}
