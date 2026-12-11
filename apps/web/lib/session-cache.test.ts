import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_CACHED_TURN_INDEXES,
  SESSION_REVALIDATE_AFTER_MS,
  clearTurnIndexCache,
  readTurnIndexCache,
  shouldRevalidateSession,
  writeTurnIndexCache,
} from '@/lib/session-cache';
import type { TurnOutlineEntry } from '@/lib/turn-outline';

function turn(turnNumber: number): TurnOutlineEntry {
  return {
    turnNumber,
    userMessageId: `u${turnNumber}`,
    question: `question ${turnNumber}`,
    answerPreview: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    loaded: false,
  };
}

describe('shouldRevalidateSession', () => {
  it('skips a fresh cache on a live socket', () => {
    expect(
      shouldRevalidateSession({
        lastFetchedAt: 1_000,
        wsConnected: true,
        now: 1_000 + SESSION_REVALIDATE_AFTER_MS - 1,
      }),
    ).toBe(false);
  });

  it('revalidates once the cache reaches the freshness window', () => {
    expect(
      shouldRevalidateSession({
        lastFetchedAt: 1_000,
        wsConnected: true,
        now: 1_000 + SESSION_REVALIDATE_AFTER_MS,
      }),
    ).toBe(true);
  });

  it('revalidates a session that was never fetched', () => {
    for (const lastFetchedAt of [null, undefined, 0]) {
      expect(shouldRevalidateSession({ lastFetchedAt, wsConnected: true, now: 5_000 })).toBe(
        true,
      );
    }
  });

  it('revalidates whenever the socket is down, however fresh the cache', () => {
    expect(
      shouldRevalidateSession({ lastFetchedAt: 4_999, wsConnected: false, now: 5_000 }),
    ).toBe(true);
  });

  it('honours a custom freshness window', () => {
    expect(
      shouldRevalidateSession({
        lastFetchedAt: 1_000,
        wsConnected: true,
        now: 3_000,
        freshMs: 1_000,
      }),
    ).toBe(true);
    expect(
      shouldRevalidateSession({
        lastFetchedAt: 1_000,
        wsConnected: true,
        now: 1_500,
        freshMs: 1_000,
      }),
    ).toBe(false);
  });
});

describe('turn index cache', () => {
  beforeEach(() => clearTurnIndexCache());

  it('returns null for a session that was never indexed', () => {
    expect(readTurnIndexCache('unknown')).toBeNull();
  });

  it('round-trips entries, fetch time, and covered turn count', () => {
    const entries = [turn(1), turn(2)];
    writeTurnIndexCache('a', entries, 1_234, 2);
    expect(readTurnIndexCache('a')).toEqual({
      entries,
      fetchedAt: 1_234,
      localTurnCount: 2,
    });
  });

  it('keeps indexes separate per session', () => {
    writeTurnIndexCache('a', [turn(1)], 1_000, 1);
    writeTurnIndexCache('b', [turn(1), turn(2)], 2_000, 2);
    expect(readTurnIndexCache('a')?.entries).toHaveLength(1);
    expect(readTurnIndexCache('b')?.fetchedAt).toBe(2_000);
  });

  it('replaces rather than appends on a refetch', () => {
    writeTurnIndexCache('a', [turn(1)], 1_000, 1);
    writeTurnIndexCache('a', [turn(1), turn(2)], 2_000, 2);
    expect(readTurnIndexCache('a')?.entries).toHaveLength(2);
  });

  it('evicts the oldest index past the cap', () => {
    for (let index = 0; index <= MAX_CACHED_TURN_INDEXES; index += 1) {
      writeTurnIndexCache(`s${index}`, [turn(1)], index, 1);
    }
    expect(readTurnIndexCache('s0')).toBeNull();
    expect(readTurnIndexCache(`s${MAX_CACHED_TURN_INDEXES}`)).not.toBeNull();
  });
});
