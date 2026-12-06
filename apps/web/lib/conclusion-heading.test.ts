import { describe, expect, it } from 'vitest';
import type { MessageResponse } from '@/lib/backend-api';
import {
  LEADING_CONCLUSION_REGEX,
  suppressedConclusionHeadingIds,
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

function message(id: string, content: string, sender = 'agent'): TranscriptItem {
  return {
    type: 'message',
    key: id,
    message: { ...base, id, content, sender_type: sender },
  };
}

function thinking(id: string): TranscriptItem {
  return {
    type: 'message',
    key: id,
    message: {
      ...base,
      id,
      content: '**结论：** reasoning',
      message_metadata: { thinking: { source: 'claude' } },
    },
  };
}

describe('LEADING_CONCLUSION_REGEX', () => {
  it('accepts full-width and ASCII colons', () => {
    expect(LEADING_CONCLUSION_REGEX.test('**结论：** done')).toBe(true);
    expect(LEADING_CONCLUSION_REGEX.test('**结论:** done')).toBe(true);
  });

  it('accepts a missing colon', () => {
    expect(LEADING_CONCLUSION_REGEX.test('**结论** done')).toBe(true);
  });
});

describe('suppressedConclusionHeadingIds', () => {
  it('keeps only the last conclusion heading in a turn', () => {
    const ids = suppressedConclusionHeadingIds([
      message('u1', 'go', 'user'),
      message('a1', '**结论：** first attempt'),
      message('a2', 'more work'),
      message('a3', '**结论：** final answer'),
    ]);
    expect(ids).toEqual(new Set(['a1']));
  });

  it('leaves a single conclusion untouched', () => {
    const ids = suppressedConclusionHeadingIds([
      message('u1', 'go', 'user'),
      message('a1', '**结论：** final answer'),
    ]);
    expect(ids.size).toBe(0);
  });

  it('does not cross turn boundaries', () => {
    const ids = suppressedConclusionHeadingIds([
      message('u1', 'first', 'user'),
      message('a1', '**结论：** first answer'),
      message('u2', 'second', 'user'),
      message('a2', '**结论：** second answer'),
    ]);
    expect(ids.size).toBe(0);
  });

  it('ignores a user message that starts with the label', () => {
    const ids = suppressedConclusionHeadingIds([
      message('u1', '**结论：** my prompt', 'user'),
      message('u2', 'again', 'user'),
      message('a1', '**结论：** answer'),
    ]);
    expect(ids.size).toBe(0);
  });

  it('ignores thinking messages', () => {
    const ids = suppressedConclusionHeadingIds([
      message('u1', 'go', 'user'),
      thinking('t1'),
      message('a1', '**结论：** answer'),
    ]);
    expect(ids.size).toBe(0);
  });
});
