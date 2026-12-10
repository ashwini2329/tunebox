export const BITRATES = [48, 96, 160, 320];

export const sourceKey = (trackId: string) => `uploads/${trackId}/source`;
/** Paths are versioned and never rewritten, so they can be cached forever. */
export const streamPrefix = (trackId: string) => `tracks/${trackId}/v1/`;
