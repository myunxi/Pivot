import { describe, expect, it } from 'vitest';
import type { MessageResponse } from '@/lib/backend-api';
import { answeredAskUserQuestionIds } from '@/lib/ask-user-question-state';

const base: MessageResponse = {
  id: 'x',
  content: '',
  sender_type: 'agent',
  created_at: '2026-01-01T00:00:00.000Z',
  requires_user_input: false,
  message_metadata: null,
};

function ask(id: string): MessageResponse {
  return {
    ...base,
    id,
    content: 'May I proceed?',
    message_metadata: {
      ask_user_question: {
        questions: [
          {
            question: 'Proceed?',
            header: 'Confirm',
            options: [{ label: 'Yes', description: '' }],
          },
        ],
      },
    },
  };
}

function user(
  id: string,
  metadata: MessageResponse['message_metadata'] = null,
): MessageResponse {
  return { ...base, id, content: 'answer', sender_type: 'user', message_metadata: metadata };
}

const queued = {
  queue: { status: 'queued' },
} as MessageResponse['message_metadata'];

describe('answeredAskUserQuestionIds', () => {
  it('marks a question answered after a user message', () => {
    expect(answeredAskUserQuestionIds([ask('q1'), user('u1')])).toEqual(new Set(['q1']));
  });

  it('keeps a question open while nothing follows it', () => {
    expect(answeredAskUserQuestionIds([ask('q1')])).toEqual(new Set());
  });

  it('does not close a question for a still-queued user message', () => {
    expect(answeredAskUserQuestionIds([ask('q1'), user('u1', queued)])).toEqual(new Set());
  });

  it('closes the question once the queued message is consumed', () => {
    const consumed = {
      queue: { status: 'consumed' },
    } as MessageResponse['message_metadata'];
    expect(answeredAskUserQuestionIds([ask('q1'), user('u1', consumed)])).toEqual(
      new Set(['q1']),
    );
  });

  it('closes every earlier open question on one user message', () => {
    expect(answeredAskUserQuestionIds([ask('q1'), ask('q2'), user('u1')])).toEqual(
      new Set(['q1', 'q2']),
    );
  });

  it('treats human senders case-insensitively', () => {
    const human = { ...user('u1'), sender_type: 'HUMAN' };
    expect(answeredAskUserQuestionIds([ask('q1'), human])).toEqual(new Set(['q1']));
  });

  it('does not carry answers across turns', () => {
    expect(
      answeredAskUserQuestionIds([ask('q1'), user('u1'), ask('q2'), user('u2')]),
    ).toEqual(new Set(['q1', 'q2']));
  });
});
