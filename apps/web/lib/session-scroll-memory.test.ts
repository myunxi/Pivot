import { describe, expect, it } from 'vitest';
import type { MessageResponse } from '@/lib/backend-api';
import {
  SESSION_SCROLL_STORAGE_PREFIX,
  clearSessionScroll,
  findMessageAnchor,
  planTranscriptScroll,
  readSessionScroll,
  resolveTranscriptIndex,
  saveSessionScroll,
  sessionScrollStorageKey,
  topVisibleTranscriptRow,
  type ScrollStorage,
} from '@/lib/session-scroll-memory';
import type { TranscriptItem } from '@/lib/turn-folding';

const base: MessageResponse = {
  id: 'x',
  content: '',
  sender_type: 'agent',
  created_at: '2026-01-01T00:00:00.000Z',
  requires_user_input: false,
  message_metadata: null,
};

const row = (id: string): TranscriptItem => ({
  type: 'message',
  key: id,
  message: { ...base, id },
});

const fold = (key: string, items: TranscriptItem[]): TranscriptItem => ({
  type: 'turn-activity',
  key,
  items,
  stepCount: items.length,
  complete: true,
  live: false,
  durationMs: null,
});

function memoryStorage(initial: Record<string, string> = {}): ScrollStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
}

describe('sessionScrollStorageKey', () => {
  it('namespaces the instance id', () => {
    expect(sessionScrollStorageKey('abc')).toBe(`${SESSION_SCROLL_STORAGE_PREFIX}abc`);
  });
});

describe('readSessionScroll', () => {
  it('reads the v1 object format', () => {
    const storage = memoryStorage({
      [sessionScrollStorageKey('s1')]: '{"key":"m1","offset":42}',
    });
    expect(readSessionScroll('s1', storage)).toEqual({ key: 'm1', offset: 42 });
  });

  it('accepts the legacy bare-key format', () => {
    const storage = memoryStorage({ [sessionScrollStorageKey('s1')]: 'm2' });
    expect(readSessionScroll('s1', storage)).toEqual({ key: 'm2', offset: 0 });
  });

  it('accepts a JSON string value', () => {
    const storage = memoryStorage({ [sessionScrollStorageKey('s1')]: '"m3"' });
    expect(readSessionScroll('s1', storage)).toEqual({ key: 'm3', offset: 0 });
  });

  it('clamps a negative offset to zero', () => {
    const storage = memoryStorage({
      [sessionScrollStorageKey('s1')]: '{"key":"m1","offset":-5}',
    });
    expect(readSessionScroll('s1', storage)?.offset).toBe(0);
  });

  it('returns null for junk', () => {
    const storage = memoryStorage({ [sessionScrollStorageKey('s1')]: '{}' });
    expect(readSessionScroll('s1', storage)).toBeNull();
  });

  it('returns null when the key is absent', () => {
    expect(readSessionScroll('s1', memoryStorage())).toBeNull();
  });

  it('returns null without storage', () => {
    expect(readSessionScroll('s1', null)).toBeNull();
  });

  it('swallows storage read errors', () => {
    const storage: ScrollStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {},
      removeItem: () => {},
    };
    expect(readSessionScroll('s1', storage)).toBeNull();
  });
});

describe('saveSessionScroll', () => {
  it('writes the object format', () => {
    const storage = memoryStorage();
    saveSessionScroll('s1', { key: 'm1', offset: 12 }, storage);
    expect(storage.data[sessionScrollStorageKey('s1')]).toBe(
      '{"key":"m1","offset":12}',
    );
  });

  it('ignores an empty key', () => {
    const storage = memoryStorage();
    saveSessionScroll('s1', { key: '', offset: 1 }, storage);
    expect(storage.data).toEqual({});
  });

  it('swallows quota errors', () => {
    const storage: ScrollStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {},
    };
    expect(() => saveSessionScroll('s1', { key: 'm1', offset: 0 }, storage)).not.toThrow();
  });
});

describe('clearSessionScroll', () => {
  it('removes the stored position', () => {
    const storage = memoryStorage({ [sessionScrollStorageKey('s1')]: 'm1' });
    clearSessionScroll('s1', storage);
    expect(storage.data).toEqual({});
  });

  it('swallows storage errors', () => {
    const storage: ScrollStorage = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {
        throw new Error('denied');
      },
    };
    expect(() => clearSessionScroll('s1', storage)).not.toThrow();
  });
});

describe('topVisibleTranscriptRow', () => {
  function scroller(top: number, rows: { key: string; top: number; bottom: number }[]) {
    return {
      getBoundingClientRect: () => ({ top }),
      querySelectorAll: () =>
        rows.map((entry) => ({
          getAttribute: (name: string) =>
            name === 'data-transcript-key' ? entry.key : null,
          getBoundingClientRect: () => ({ top: entry.top, bottom: entry.bottom }),
        })),
    } as unknown as HTMLElement;
  }

  it('returns the first row crossing the viewport top', () => {
    const element = scroller(100, [
      { key: 'a', top: 0, bottom: 90 },
      { key: 'b', top: 100, bottom: 200 },
      { key: 'c', top: 200, bottom: 300 },
    ]);
    expect(topVisibleTranscriptRow(element)).toEqual({ key: 'b', offset: 0 });
  });

  it('reports the offset above the viewport', () => {
    const element = scroller(100, [
      { key: 'a', top: 40, bottom: 130 },
    ]);
    expect(topVisibleTranscriptRow(element)).toEqual({ key: 'a', offset: 60 });
  });

  it('returns null when nothing is visible', () => {
    const element = scroller(100, []);
    expect(topVisibleTranscriptRow(element)).toBeNull();
  });
});

describe('findMessageAnchor', () => {
  it('finds an exact row key', () => {
    expect(findMessageAnchor([row('a'), row('b')], 'b')).toBe(1);
  });

  it('finds a message inside a fold', () => {
    expect(findMessageAnchor([row('a'), fold('turn-activity-b', [row('b')])], 'b')).toBe(1);
  });

  it('returns null when missing', () => {
    expect(findMessageAnchor([row('a')], 'z')).toBeNull();
  });
});

describe('resolveTranscriptIndex', () => {
  it('resolves an exact row key', () => {
    expect(resolveTranscriptIndex([row('a'), row('b')], 'b')).toBe(1);
  });

  it('resolves a folded row key through its first child', () => {
    const items = [row('a'), fold('turn-activity-b', [row('b')])];
    expect(resolveTranscriptIndex(items, 'turn-activity-b')).toBe(1);
  });

  it('resolves a message now folded into a summary', () => {
    const items = [row('a'), fold('turn-activity-b', [row('b'), row('c')])];
    expect(resolveTranscriptIndex(items, 'c')).toBe(1);
  });

  it('returns null for a vanished row', () => {
    expect(resolveTranscriptIndex([row('a')], 'gone')).toBeNull();
  });
});

describe('planTranscriptScroll', () => {
  const items = [row('a'), row('b'), row('c')];

  it('prefers an explicit message anchor over the remembered row', () => {
    const plan = planTranscriptScroll({
      items,
      saved: { key: 'c', offset: 0 },
      anchorMessageId: 'a',
    });
    expect(plan).toMatchObject({
      index: 0,
      align: 'start',
      restored: true,
    });
  });

  it('restores the remembered row', () => {
    const plan = planTranscriptScroll({
      items,
      saved: { key: 'b', offset: 30 },
    });
    expect(plan.initialPosition).toEqual({ index: 1, align: 'start' });
  });

  it('falls back to the bottom when the remembered row is gone', () => {
    const plan = planTranscriptScroll({
      items,
      saved: { key: 'gone', offset: 30 },
    });
    expect(plan).toEqual({
      index: 2,
      align: 'end',
      initialPosition: { index: 2, align: 'end' },
      restored: false,
    });
  });

  it('starts at the bottom with no memory', () => {
    expect(planTranscriptScroll({ items, saved: null }).align).toBe('end');
  });

  it('handles an empty transcript', () => {
    const plan = planTranscriptScroll({ items: [], saved: null });
    expect(plan.index).toBe(0);
  });

  it('falls back to the tail when the explicit anchor is missing', () => {
    const plan = planTranscriptScroll({
      items,
      saved: null,
      anchorMessageId: 'missing',
    });
    expect(plan.restored).toBe(false);
    expect(plan.index).toBe(2);
  });
});

describe('storage availability', () => {
  it('returns null outside a browser (node test environment)', () => {
    expect(readSessionScroll('s1')).toBeNull();
  });
});
