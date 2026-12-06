/**
 * Per-tab transcript scroll memory.
 *
 * Reopening a session should land where the reader left it, not at the bottom.
 * The position is stored in `sessionStorage` (one value per tab) and restored
 * through Virtuoso's `initialTopMostItemIndex`; the pixel offset is applied
 * once the row is laid out.
 */

import { itemMessageIds } from '@/lib/transcript-prepend';
import type { TranscriptItem } from '@/lib/turn-folding';

export const SESSION_SCROLL_STORAGE_PREFIX = 'vicoa:session:scroll:v1:';

export interface SavedSessionScroll {
  key: string;
  offset: number;
}

export interface ScrollStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function sessionScrollStorageKey(instanceId: string): string {
  return `${SESSION_SCROLL_STORAGE_PREFIX}${instanceId}`;
}

/** `sessionStorage` when it exists and can be read; otherwise null. */
export function defaultScrollStorage(): ScrollStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function parseSaved(raw: string): SavedSessionScroll | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // Pre-v1 format was the bare row key.
    return { key: trimmed, offset: 0 };
  }
  if (typeof parsed === 'string') {
    return parsed ? { key: parsed, offset: 0 } : null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.key !== 'string' || record.key.length === 0) return null;
  const offset =
    typeof record.offset === 'number' && Number.isFinite(record.offset) && record.offset > 0
      ? record.offset
      : 0;
  return { key: record.key, offset };
}

export function readSessionScroll(
  instanceId: string,
  storage: ScrollStorage | null = defaultScrollStorage(),
): SavedSessionScroll | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(sessionScrollStorageKey(instanceId));
    return raw === null ? null : parseSaved(raw);
  } catch {
    return null;
  }
}

export function saveSessionScroll(
  instanceId: string,
  value: SavedSessionScroll,
  storage: ScrollStorage | null = defaultScrollStorage(),
): void {
  if (!storage || !value.key) return;
  try {
    storage.setItem(
      sessionScrollStorageKey(instanceId),
      JSON.stringify({ key: value.key, offset: Math.max(0, value.offset) }),
    );
  } catch {
    // Quota or privacy mode: remembering the position is best-effort.
  }
}

export function clearSessionScroll(
  instanceId: string,
  storage: ScrollStorage | null = defaultScrollStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(sessionScrollStorageKey(instanceId));
  } catch {
    // Best-effort.
  }
}

/**
 * First rendered transcript row whose bottom edge has crossed the scroller's
 * top edge, plus how far its top is above that edge.
 */
export function topVisibleTranscriptRow(
  scroller: HTMLElement,
): SavedSessionScroll | null {
  const rows = scroller.querySelectorAll<HTMLElement>('[data-transcript-key]');
  const viewportTop = scroller.getBoundingClientRect().top;
  for (const row of Array.from(rows)) {
    const key = row.getAttribute('data-transcript-key');
    if (!key) continue;
    const rect = row.getBoundingClientRect();
    if (rect.bottom > viewportTop) {
      return { key, offset: Math.max(0, viewportTop - rect.top) };
    }
  }
  return null;
}

/**
 * Row index carrying a message id (including folded children) or an exact row
 * key. Used both to resolve remembered keys and jump targets.
 */
export function findMessageAnchor(
  items: readonly TranscriptItem[],
  key: string,
): number | null {
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (item.key === key) return index;
    if (itemMessageIds(item).includes(key)) return index;
  }
  return null;
}

/**
 * Resolve a remembered row key to a current row index:
 * - exact row key;
 * - `turn-activity-<first child>` via the first child message;
 * - a message id now folded into a turn-activity summary.
 */
export function resolveTranscriptIndex(
  items: readonly TranscriptItem[],
  key: string,
): number | null {
  const exact = items.findIndex((item) => item.key === key);
  if (exact >= 0) return exact;
  if (key.startsWith('turn-activity-')) {
    const childId = key.slice('turn-activity-'.length);
    const child = findMessageAnchor(items, childId);
    if (child !== null) return child;
  }
  return findMessageAnchor(items, key);
}

export interface TranscriptScrollPlan {
  index: number;
  align: 'start' | 'end';
  /** Value for Virtuoso's `initialTopMostItemIndex`. */
  initialPosition: { index: number; align: 'start' | 'end' };
  /** True when a stored position or explicit anchor won. */
  restored: boolean;
}

export interface PlanTranscriptScrollInput {
  items: readonly TranscriptItem[];
  saved: SavedSessionScroll | null;
  anchorMessageId?: string | null;
}

/**
 * Choose the initial row: an explicit `?message=` anchor first, then the
 * remembered row, then the bottom. A remembered row that no longer exists
 * (deleted, or history reset) falls back to the bottom.
 */
export function planTranscriptScroll({
  items,
  saved,
  anchorMessageId,
}: PlanTranscriptScrollInput): TranscriptScrollPlan {
  const tailIndex = Math.max(0, items.length - 1);

  if (anchorMessageId) {
    const anchor = findMessageAnchor(items, anchorMessageId);
    if (anchor !== null) {
      return {
        index: anchor,
        align: 'start',
        initialPosition: { index: anchor, align: 'start' },
        restored: true,
      };
    }
  }

  if (saved) {
    const index = resolveTranscriptIndex(items, saved.key);
    if (index !== null) {
      return {
        index,
        align: 'start',
        initialPosition: { index, align: 'start' },
        restored: true,
      };
    }
  }

  return {
    index: tailIndex,
    align: 'end',
    initialPosition: { index: tailIndex, align: 'end' },
    restored: false,
  };
}
