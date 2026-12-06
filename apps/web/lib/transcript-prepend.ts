/**
 * Virtuoso `firstItemIndex` bookkeeping for prepended transcript history.
 *
 * Virtuoso assumes item indexes never shift. Prepending older rows would
 * renumber every existing row and break both the scroll anchor and
 * `scrollToIndex`. Giving the first row a high base index and decrementing it
 * by the number of prepended rows keeps existing rows on their old numbers.
 */

import type { TranscriptItem } from '@/lib/turn-folding';

/** Base index of the first row; large enough for any realistic history. */
export const FIRST_ITEM_INDEX_BASE = 1_000_000;

/** Message ids carried by a row, including folded children. */
export function itemMessageIds(item: TranscriptItem): string[] {
  switch (item.type) {
    case 'message':
      return [item.message.id];
    case 'tool-group':
    case 'subagent-group':
      return item.messages.map((message) => message.id);
    case 'turn-activity':
      return item.items.flatMap(itemMessageIds);
    default:
      return [];
  }
}

/**
 * First message id in the list, skipping leading separators. Anchoring on the
 * first *message* (not the first row) means an added date separator or a row
 * type change does not look like a prepend.
 */
export function firstMessageId(items: readonly TranscriptItem[]): string | null {
  for (const item of items) {
    const [id] = itemMessageIds(item);
    if (id) return id;
  }
  return null;
}

/**
 * Number of rows prepended before the row that carries `previousFirstId`.
 * Returns 0 when the anchor is gone (the caller then re-bases instead of
 * guessing).
 */
export function prependedRowCount(
  previousFirstId: string | null,
  items: readonly TranscriptItem[],
): number {
  if (!previousFirstId) return 0;
  const anchorIndex = items.findIndex((item) =>
    itemMessageIds(item).includes(previousFirstId),
  );
  return anchorIndex < 0 ? 0 : anchorIndex;
}

/** New first-row index after prepending, never below zero. */
export function nextFirstItemIndex(current: number, prependedRows: number): number {
  return Math.max(0, current - Math.max(0, prependedRows));
}
