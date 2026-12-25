let ahead = 0;
/** The time at the server. A computer's own clock can be hours off, and no time that people rely on must be. */
export const serverNow = () => Date.now() - ahead;

/** Reads the server's clock from an answer. */
export function heardAt(response: Response) {
  const apart = Date.now() - Date.parse(response.headers.get('date') ?? '');
  // The header has whole seconds and the answer takes a moment, so a small difference means nothing.
  ahead = Math.abs(apart) > 10_000 ? apart : 0;
}
