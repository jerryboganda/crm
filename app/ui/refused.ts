/** Its message is the server's error code, which `app/language.ts` can put into words. */
export class Refused extends Error {
  readonly status: number;
  /** The colleague who has the chat, when that is the reason. */
  readonly owner?: string;
  /** What the refusal is about, in the words of the service. */
  readonly about?: string;
  constructor(status: number, answer: { error?: unknown; owner?: string; about?: string } | undefined) {
    super(typeof answer?.error === 'string' ? answer.error : 'unavailable');
    this.status = status;
    this.owner = answer?.owner;
    this.about = answer?.about;
  }
}

/** The service said no, which asking again does not change. Anything else may pass. */
export const isFinal = (error: unknown) => error instanceof Refused && [400, 403, 404].includes(error.status);
