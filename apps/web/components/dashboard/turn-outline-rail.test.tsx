// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TurnOutlineRail } from '@/components/dashboard/turn-outline-rail';
import type { TurnOutlineEntry } from '@/lib/turn-outline';

afterEach(cleanup);

function turn(turnNumber: number, overrides: Partial<TurnOutlineEntry> = {}): TurnOutlineEntry {
  return {
    turnNumber,
    userMessageId: `user-${turnNumber}`,
    question: `Question ${turnNumber}`,
    answerPreview: `Answer ${turnNumber}`,
    createdAt: '2026-12-06T10:00:00Z',
    loaded: true,
    ...overrides,
  };
}

describe('TurnOutlineRail', () => {
  it('does not render for a single-turn session', () => {
    const { container } = render(
      <TurnOutlineRail turns={[turn(1)]} activeTurn={1} onJump={() => {}} />,
    );
    expect(container.querySelector('[data-turn-rail]')).toBeNull();
  });

  it('marks the active turn and jumps on click', () => {
    const onJump = vi.fn();
    render(
      <TurnOutlineRail turns={[turn(1), turn(2), turn(3)]} activeTurn={2} onJump={onJump} />,
    );
    const active = screen.getByLabelText('跳转到第 2 轮');
    expect(active.getAttribute('aria-current')).toBe('true');
    fireEvent.click(screen.getByLabelText('跳转到第 3 轮'));
    expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ turnNumber: 3 }));
  });

  it('pulses the pending turn and previews its question', () => {
    render(
      <TurnOutlineRail
        turns={[turn(1), turn(2)]}
        activeTurn={1}
        pendingTurnId="user-2"
        onJump={() => {}}
      />,
    );
    const pending = screen.getByLabelText('跳转到第 2 轮');
    expect(pending.querySelector('.animate-pulse')).toBeTruthy();
    fireEvent.mouseEnter(screen.getByLabelText('跳转到第 1 轮'));
    expect(screen.getByRole('tooltip').textContent).toContain('Question 1');
  });

  it('shows the load hint for an unloaded turn', () => {
    render(
      <TurnOutlineRail
        turns={[turn(1), turn(2, { loaded: false, answerPreview: '' })]}
        activeTurn={1}
        onJump={() => {}}
      />,
    );
    fireEvent.mouseEnter(screen.getByLabelText('跳转到第 2 轮'));
    expect(screen.getByRole('tooltip').textContent).toContain('点击跳转后加载回答');
  });
});
