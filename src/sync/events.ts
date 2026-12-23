/** A game saved new stats on this device. */
export const STATS_UPDATED_EVENT = 'playpal:stats-updated';
/** Sync wrote server data into localStorage; screens holding stats should reload. */
export const STATS_MERGED_EVENT = 'playpal:stats-merged';

export function emit(name: string): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(name));
}

export const notifyStatsUpdated = () => emit(STATS_UPDATED_EVENT);
