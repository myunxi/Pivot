/**
 * Frozen ordering time for sidebar sessions.
 *
 * The sidebar receives live updates over the websocket. Sorting directly on
 * `latest_message_at` makes a row jump to the top the moment any message
 * arrives — while the user is reading or about to click it. Instead the order
 * time is captured once per session and only re-based on an explicit REST
 * refresh (window focus, manual reload).
 */

import type { AgentInstanceResponse } from '@/lib/backend-api';

/** The session's ordering instant: latest message, else start, else 0. */
export function sessionOrderTime(instance: AgentInstanceResponse): number {
  const raw = instance.latest_message_at || instance.started_at;
  if (!raw) return 0;
  const time = new Date(raw).getTime();
  return Number.isFinite(time) ? time : 0;
}

/**
 * Add newly seen sessions to a frozen order map, leaving known sessions at
 * their captured instant. Returns the same Map when nothing is new so callers
 * can use it directly as a `setState` value without re-rendering.
 */
export function mergeSessionOrder(
  previous: ReadonlyMap<string, number>,
  instances: readonly AgentInstanceResponse[],
): Map<string, number> {
  let next: Map<string, number> | null = null;
  for (const instance of instances) {
    if (previous.has(instance.id)) continue;
    if (next === null) next = new Map(previous);
    next.set(instance.id, sessionOrderTime(instance));
  }
  return next ?? (previous as Map<string, number>);
}

/** Recompute every session's instant. Only for a REST list refresh. */
export function rebaseSessionOrder(
  instances: readonly AgentInstanceResponse[],
): Map<string, number> {
  return new Map(instances.map((instance) => [instance.id, sessionOrderTime(instance)]));
}
