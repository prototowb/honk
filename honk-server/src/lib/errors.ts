// Publish failures that must not be treated as "nothing happened" (INIT-021).

// The request that makes a post live was sent, but we never learned the result
// (timeout, dropped connection, 5xx). The post may be live: never auto-retry.
export class UnknownOutcomeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnknownOutcomeError';
  }
}

// Some of a multi-part post is live (an X thread that stopped midway).
export class PartialPublishError extends Error {
  readonly postedIds: string[];
  // The part it stopped at timed out, so that one may be live as well.
  readonly unclear: boolean;
  constructor(message: string, postedIds: string[], unclear = false) {
    super(message);
    this.unclear = unclear;
    this.name = 'PartialPublishError';
    this.postedIds = postedIds;
  }
}

export function outcomeUnclear(e: unknown): boolean {
  return e instanceof UnknownOutcomeError || (e instanceof PartialPublishError && e.unclear);
}
