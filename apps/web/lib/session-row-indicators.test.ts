import { describe, expect, it } from 'vitest';
import { showsAwaitingInputDot } from '@/lib/session-row-indicators';

function input(overrides: Partial<Parameters<typeof showsAwaitingInputDot>[0]> = {}) {
  return {
    id: 'session-1',
    status: 'AWAITING_INPUT',
    foreign: false,
    selectedInstanceId: null,
    ...overrides,
  };
}

describe('showsAwaitingInputDot', () => {
  it('shows for an awaiting session that is not selected', () => {
    expect(showsAwaitingInputDot(input())).toBe(true);
  });

  it('hides for the currently selected session', () => {
    expect(showsAwaitingInputDot(input({ selectedInstanceId: 'session-1' }))).toBe(false);
  });

  it('hides for a shared session owned by someone else', () => {
    expect(showsAwaitingInputDot(input({ foreign: true }))).toBe(false);
  });

  it('hides for every other status', () => {
    for (const status of ['ACTIVE', 'REVIEWED', 'COMPLETED', 'FAILED', 'STALE']) {
      expect(showsAwaitingInputDot(input({ status }))).toBe(false);
    }
  });
});
