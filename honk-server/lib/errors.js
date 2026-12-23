// Publish failures that must not be treated as "nothing happened" (INIT-021).
// The request that makes a post live was sent, but we never learned the result
// (timeout, dropped connection, 5xx). The post may be live: never auto-retry.
export class UnknownOutcomeError extends Error {
    constructor(message) {
        super(message);
        this.name = 'UnknownOutcomeError';
    }
}
// Some of a multi-part post is live (an X thread that stopped midway).
export class PartialPublishError extends Error {
    postedIds;
    // The part it stopped at timed out, so that one may be live as well.
    unclear;
    constructor(message, postedIds, unclear = false) {
        super(message);
        this.unclear = unclear;
        this.name = 'PartialPublishError';
        this.postedIds = postedIds;
    }
}
export function outcomeUnclear(e) {
    return e instanceof UnknownOutcomeError || (e instanceof PartialPublishError && e.unclear);
}
