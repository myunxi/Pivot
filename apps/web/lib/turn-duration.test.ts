import { describe, expect, it } from 'vitest';
import type { MessageResponse } from '@/lib/backend-api';
import {
  foldSettledTurns,
  formatTurnDuration,
  turnActivityLabel,
  turnDurationMs,
  type TranscriptItem,
} from '@/lib/turn-folding';

const base: MessageResponse = {
  id: 'x',
  content: '',
  sender_type: 'agent',
  created_at: '2026-01-01T00:00:00.000Z',
  requires_user_input: false,
  message_metadata: null,
};

function row(id: string, createdAt: string, sender = 'agent'): TranscriptItem {
  return {
    type: 'message',
    key: id,
    message: { ...base, id, content: `text ${id}`, sender_type: sender, created_at: createdAt },
  };
}

describe('turnDurationMs', () => {
  it('measures latest minus earliest timestamp', () => {
    const turn = [
      row('u', '2026-01-01T00:00:00.000Z', 'user'),
      row('a1', '2026-01-01T00:00:30.000Z'),
      row('a2', '2026-01-01T00:01:24.000Z'),
    ];
    expect(turnDurationMs(turn)).toBe(84_000);
  });

  it('returns null with fewer than two timestamps', () => {
    expect(turnDurationMs([row('a', '2026-01-01T00:00:00.000Z')])).toBeNull();
  });

  it('ignores unparseable timestamps', () => {
    expect(
      turnDurationMs([
        row('a', 'nope'),
        row('b', '2026-01-01T00:00:00.000Z'),
      ]),
    ).toBeNull();
  });

  it('includes messages inside groups', () => {
    const turn: TranscriptItem[] = [
      row('u', '2026-01-01T00:00:00.000Z', 'user'),
      {
        type: 'tool-group',
        key: 'tools-a',
        messages: [
          { ...base, id: 't1', created_at: '2026-01-01T00:00:10.000Z' },
          { ...base, id: 't2', created_at: '2026-01-01T00:00:20.000Z' },
        ],
      },
    ];
    expect(turnDurationMs(turn)).toBe(20_000);
  });
});

describe('formatTurnDuration', () => {
  it('formats seconds', () => {
    expect(formatTurnDuration(45_000)).toBe('45s');
  });

  it('rounds sub-second durations up to 1s', () => {
    expect(formatTurnDuration(200)).toBe('1s');
    expect(formatTurnDuration(0)).toBe('1s');
  });

  it('formats minutes with padded seconds', () => {
    expect(formatTurnDuration(84_000)).toBe('1m 24s');
  });

  it('formats hours with padded minutes', () => {
    expect(formatTurnDuration(3_900_000)).toBe('1h 05m');
  });

  it('rejects negatives and non-finite values', () => {
    expect(formatTurnDuration(-1)).toBeNull();
    expect(formatTurnDuration(Number.NaN)).toBeNull();
    expect(formatTurnDuration(null)).toBeNull();
  });
});

describe('folded turn duration', () => {
  it('carries the measured duration onto the activity row', () => {
    const items = foldSettledTurns([
      row('u', '2026-01-01T00:00:00.000Z', 'user'),
      row('a1', '2026-01-01T00:00:05.000Z'),
      row('a2', '2026-01-01T00:00:20.000Z'),
    ]);
    const fold = items.find((item) => item.type === 'turn-activity');
    expect(fold?.type === 'turn-activity' ? fold.durationMs : null).toBe(20_000);
  });

  it('appends the duration to the activity label', () => {
    expect(
      turnActivityLabel({ stepCount: 3, live: false, durationMs: 84_000 }),
    ).toBe('3 steps · 本轮执行耗时 1m 24s');
  });

  it('keeps the running status after the duration', () => {
    expect(
      turnActivityLabel({ stepCount: 2, live: true, durationMs: 5_000 }, 'responding'),
    ).toBe('Working · 2 steps · 本轮执行耗时 5s (responding)');
  });
});
