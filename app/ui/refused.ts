/** Its message is the server's error code, which `app/language.ts` can put into words. */
export class Refused extends Error {
  readonly status: number;
  /** The colleague who has the chat, when that is the reason. */
  readonly owner?: string;
  constructor(status: number, answer: { error?: unknown; owner?: string } | undefined) {
    super(typeof answer?.error === 'string' ? answer.error : 'unavailable');
    this.status = status;
    this.owner = answer?.owner;
  }
}
