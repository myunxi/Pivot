/** How many pages of older history a turn jump may load before giving up. */
export const TURN_JUMP_MAX_PAGES = 40;

export type TurnJumpPlan = 'scroll' | 'load' | 'give-up';

/**
 * Decide what a jump to `targetId` needs:
 * - already in the loaded transcript → scroll to it;
 * - not loaded but older history remains → load a page and retry;
 * - not loaded and history is exhausted → give up.
 */
export function planTurnJump(
  targetId: string,
  loadedIds: ReadonlySet<string>,
  hasOlder: boolean,
): TurnJumpPlan {
  if (loadedIds.has(targetId)) return 'scroll';
  return hasOlder ? 'load' : 'give-up';
}
