import { describe, expect, it } from 'vitest';
import type { MessageResponse } from '@/lib/backend-api';
import {
  FIRST_ITEM_INDEX_BASE,
  firstMessageId,
  itemMessageIds,
  nextFirstItemIndex,
  prependedRowCount,
} from '@/lib/transcript-prepend';
import type { TranscriptItem } from '@/lib/turn-folding';

const base: MessageResponse = {
  id: 'x',
  content: '',
  sender_type: 'agent',
  created_at: '2026-01-01T00:00:00.000Z',
  requires_user_input: false,
  message_metadata: null,
};

const message = (id: string): MessageResponse => ({ ...base, id });
const row = (id: string): TranscriptItem => ({ type: 'message', key: id, message: message(id) });
const separator = (key: string): TranscriptItem => ({
  type: 'separator',
  date: key,
  key: `sep-${key}`,
});
const thinking = (): TranscriptItem => ({ type: 'thinking', key: 'thinking' });

describe('itemMessageIds', () => {
  it('returns the message id for a message row', () => {
    expect(itemMessageIds(row('m1'))).toEqual(['m1']);
  });

  it('returns every id in a tool group', () => {
    expect(
      itemMessageIds({
        type: 'tool-group',
        key: 'tools-m1',
        messages: [message('m1'), message('m2')],
      }),
    ).toEqual(['m1', 'm2']);
  });

  it('returns every id in a subagent group', () => {
    expect(
      itemMessageIds({
        type: 'subagent-group',
        key: 'sub-m1',
        messages: [message('m1'), message('m2')],
        subagentType: 'Explore',
        description: 'search',
      }),
    ).toEqual(['m1', 'm2']);
  });

  it('recurses into a folded turn', () => {
    expect(
      itemMessageIds({
        type: 'turn-activity',
        key: 'turn-activity-m1',
        items: [row('m1'), row('m2')],
        stepCount: 2,
        complete: true,
        live: false,
        durationMs: null,
      }),
    ).toEqual(['m1', 'm2']);
  });

  it('returns no ids for separators and thinking rows', () => {
    expect(itemMessageIds(separator('Jan 1'))).toEqual([]);
    expect(itemMessageIds(thinking())).toEqual([]);
  });
});

describe('firstMessageId', () => {
  it('skips leading separators', () => {
    expect(firstMessageId([separator('Jan 1'), row('m1')])).toBe('m1');
  });

  it('looks inside a folded turn', () => {
    expect(
      firstMessageId([
        {
          type: 'turn-activity',
          key: 'turn-activity-m1',
          items: [row('m1')],
          stepCount: 1,
          complete: true,
          live: false,
          durationMs: null,
        },
      ]),
    ).toBe('m1');
  });

  it('returns null when no row carries a message', () => {
    expect(firstMessageId([separator('Jan 1'), thinking()])).toBeNull();
  });
});

describe('prependedRowCount', () => {
  it('counts rows inserted before the anchor', () => {
    const items = [separator('Jan 2'), row('new'), row('m1')];
    expect(prependedRowCount('m1', items)).toBe(2);
  });

  it('returns 0 when the separator was added but nothing else changed', () => {
    expect(prependedRowCount('m1', [separator('Jan 2'), row('m1')])).toBe(1);
  });

  it('returns 0 when the anchor is gone', () => {
    expect(prependedRowCount('missing', [row('m2')])).toBe(0);
  });

  it('finds an anchor inside a folded turn', () => {
    expect(
      prependedRowCount('m2', [
        row('new'),
        {
          type: 'turn-activity',
          key: 'turn-activity-m2',
          items: [row('m2')],
          stepCount: 1,
          complete: true,
          live: false,
          durationMs: null,
        },
      ]),
    ).toBe(1);
  });

  it('returns 0 when there is no previous anchor', () => {
    expect(prependedRowCount(null, [row('m1')])).toBe(0);
  });
});

describe('nextFirstItemIndex', () => {
  it('subtracts the prepended rows', () => {
    expect(nextFirstItemIndex(FIRST_ITEM_INDEX_BASE, 3)).toBe(FIRST_ITEM_INDEX_BASE - 3);
  });

  it('never goes below zero', () => {
    expect(nextFirstItemIndex(1, 5)).toBe(0);
  });

  it('treats a negative count as zero', () => {
    expect(nextFirstItemIndex(10, -4)).toBe(10);
  });
});
