/**
 * Cross-navigation session cache policy.
 *
 * The message store keeps a session's rows between visits, so switching back
 * paints immediately; the remaining question is whether the page must re-read
 * the daemon on mount. The shared WebSocket already runs a watermark catch-up
 * as soon as a session page subscribes, so a fresh cache does not need a full
 * 200-message revalidation — only a stale cache or a dead socket does. The
 * turn-index cache below applies the same idea to the backend's user-turn
 * index, which otherwise gets refetched on every switch.
 */

import type { TurnOutlineEntry } from '@/lib/turn-outline';

/** A cache older than this is revalidated on mount even with a live socket. */
export const SESSION_REVALIDATE_AFTER_MS = 30_000;

/** Cap on retained per-session turn indexes, matching the message store. */
export const MAX_CACHED_TURN_INDEXES = 20;

export interface SessionRevalidationInput {
  /** Epoch ms of the last authoritative fetch; 0/null when never fetched. */
  lastFetchedAt: number | null | undefined;
  /** Whether the shared WebSocket has completed its handshake. */
  wsConnected: boolean;
  now: number;
  freshMs?: number;
}

/**
 * Whether a cached session must be re-read from the daemon when its page
 * mounts. Fresh cache on a live socket: no — the stream hook's catch-up keeps
 * the rows current, and the switch can skip both the REST round-trip and the
 * full-page re-hydration. Otherwise: yes — the cache is stale, has never been
 * filled, or no socket is up to catch up on.
 */
export function shouldRevalidateSession({
  lastFetchedAt,
  wsConnected,
  now,
  freshMs = SESSION_REVALIDATE_AFTER_MS,
}: SessionRevalidationInput): boolean {
  if (!wsConnected) return true;
  if (typeof lastFetchedAt !== 'number' || lastFetchedAt <= 0) return true;
  return now - lastFetchedAt >= freshMs;
}

export interface CachedTurnIndex {
  entries: TurnOutlineEntry[];
  /** Epoch ms the index was fetched. */
  fetchedAt: number;
  /** Local turn count the request was issued against; see `page.tsx`. */
  localTurnCount: number;
}

const turnIndexCache = new Map<string, CachedTurnIndex>();

/** Cached user-turn index for a session, or null when never fetched. */
export function readTurnIndexCache(instanceId: string): CachedTurnIndex | null {
  return turnIndexCache.get(instanceId) ?? null;
}

/**
 * Remember a fetched turn index. Re-inserting refreshes its recency; the
 * oldest entry is dropped once the cap is exceeded.
 */
export function writeTurnIndexCache(
  instanceId: string,
  entries: TurnOutlineEntry[],
  fetchedAt: number,
  localTurnCount: number,
): void {
  turnIndexCache.delete(instanceId);
  turnIndexCache.set(instanceId, { entries, fetchedAt, localTurnCount });
  while (turnIndexCache.size > MAX_CACHED_TURN_INDEXES) {
    const oldest = turnIndexCache.keys().next().value;
    if (oldest === undefined) break;
    turnIndexCache.delete(oldest);
  }
}

/** Test seam: drop every cached turn index. */
export function clearTurnIndexCache(): void {
  turnIndexCache.clear();
}
