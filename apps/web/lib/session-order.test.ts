import { describe, expect, it } from 'vitest';
import type { AgentInstanceResponse } from '@/lib/backend-api';
import {
  mergeSessionOrder,
  rebaseSessionOrder,
  sessionOrderTime,
} from '@/lib/session-order';

function instance(
  id: string,
  startedAt: string,
  latestAt: string | null = null,
): AgentInstanceResponse {
  return {
    id,
    started_at: startedAt,
    latest_message_at: latestAt,
  } as AgentInstanceResponse;
}

describe('sessionOrderTime', () => {
  it('prefers the latest message time', () => {
    const row = instance('a', '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z');
    expect(sessionOrderTime(row)).toBe(Date.parse('2026-01-02T00:00:00Z'));
  });

  it('falls back to the start time', () => {
    const row = instance('a', '2026-01-01T00:00:00Z');
    expect(sessionOrderTime(row)).toBe(Date.parse('2026-01-01T00:00:00Z'));
  });

  it('returns 0 for an unparseable timestamp', () => {
    const row = instance('a', 'not-a-date', 'still-not-a-date');
    expect(sessionOrderTime(row)).toBe(0);
  });
});

describe('mergeSessionOrder', () => {
  it('captures only sessions it has not seen', () => {
    const previous = new Map([['a', 1]]);
    const next = mergeSessionOrder(previous, [
      instance('a', '2026-01-09T00:00:00Z'),
      instance('b', '2026-01-03T00:00:00Z'),
    ]);
    expect(next.get('a')).toBe(1);
    expect(next.get('b')).toBe(Date.parse('2026-01-03T00:00:00Z'));
  });

  it('returns the original map when nothing is new', () => {
    const previous = new Map([['a', 1]]);
    const next = mergeSessionOrder(previous, [instance('a', '2026-01-09T00:00:00Z')]);
    expect(next).toBe(previous);
  });
});

describe('rebaseSessionOrder', () => {
  it('recomputes every session from the current list', () => {
    const next = rebaseSessionOrder([
      instance('a', '2026-01-01T00:00:00Z', '2026-01-05T00:00:00Z'),
      instance('b', '2026-01-02T00:00:00Z'),
    ]);
    expect(next.get('a')).toBe(Date.parse('2026-01-05T00:00:00Z'));
    expect(next.get('b')).toBe(Date.parse('2026-01-02T00:00:00Z'));
  });
});
