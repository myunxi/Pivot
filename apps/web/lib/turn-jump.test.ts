import { describe, expect, it } from 'vitest';
import { planTurnJump } from '@/lib/turn-jump';

describe('planTurnJump', () => {
  it('scrolls when the target is already loaded', () => {
    expect(planTurnJump('m1', new Set(['m1']), false)).toBe('scroll');
  });

  it('loads when older history remains', () => {
    expect(planTurnJump('m1', new Set(['m2']), true)).toBe('load');
  });

  it('gives up when history is exhausted', () => {
    expect(planTurnJump('m1', new Set(['m2']), false)).toBe('give-up');
  });
});
