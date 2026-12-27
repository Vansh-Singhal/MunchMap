const INDIA_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export const indiaDate = (now: Date = new Date()): string =>
  new Date(now.getTime() + INDIA_OFFSET_MS).toISOString().slice(0, 10);
