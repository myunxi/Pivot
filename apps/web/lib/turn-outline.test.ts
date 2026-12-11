import { describe, expect, it } from 'vitest';
import type { MessageResponse } from '@/lib/backend-api';
import {
  ANSWER_PREVIEW_CHARS,
  TURN_RAIL_RADIUS,
  TURN_RAIL_WINDOW,
  buildTurnOutline,
  formatTurnTimestamp,
  layoutTurnTicks,
  mergeTurnOutline,
  placeTurnPreview,
  resolveActiveTurn,
  turnAnswerPreview,
  turnForRowKey,
  turnIndexFromMessages,
  turnRailStart,
  turnsInWindow,
  type TurnOutline,
  type TurnOutlineEntry,
} from '@/lib/turn-outline';
import type { TranscriptItem } from '@/lib/turn-folding';

const base: MessageResponse = {
  id: 'x',
  content: '',
  sender_type: 'agent',
  created_at: '2026-01-01T00:00:00.000Z',
  requires_user_input: false,
  message_metadata: null,
};

function message(
  id: string,
  content: string,
  sender = 'agent',
  createdAt = '2026-01-01T00:00:00.000Z',
): MessageResponse {
  return { ...base, id, content, sender_type: sender, created_at: createdAt };
}

function row(id: string, content: string, sender = 'agent'): TranscriptItem {
  return { type: 'message', key: id, message: message(id, content, sender) };
}

describe('buildTurnOutline', () => {
  it('starts a turn at each user message and maps the following rows', () => {
    const tools: TranscriptItem = {
      type: 'tool-group',
      key: 'tools-1',
      messages: [message('t1', 'Using tool: Read'), message('t2', 'Using tool: Grep')],
    };
    const items: TranscriptItem[] = [
      row('u1', 'first question', 'user'),
      row('a1', 'working'),
      tools,
      row('a2', 'first answer'),
      row('u2', 'second question', 'user'),
      row('a3', 'second answer'),
    ];
    const outline = buildTurnOutline(items);

    expect(outline.turns).toHaveLength(2);
    expect(outline.turns[0]).toMatchObject({
      turnNumber: 1,
      userMessageId: 'u1',
      question: 'first question',
      answerPreview: 'working first answer',
      loaded: true,
    });
    expect(outline.turns[1].question).toBe('second question');
    expect(outline.turnByRowKey.get('u1')).toBe(1);
    expect(outline.turnByRowKey.get('a1')).toBe(1);
    expect(outline.turnByRowKey.get('tools-1')).toBe(1);
    expect(outline.turnByRowKey.get('t2')).toBe(1);
    expect(outline.turnByRowKey.get('u2')).toBe(2);
    expect(outline.turnByRowKey.get('a3')).toBe(2);
  });

  it('maps folded rows and their children to the owning turn', () => {
    const items: TranscriptItem[] = [
      row('u1', 'go', 'user'),
      {
        type: 'turn-activity',
        key: 'turn-activity-a1',
        items: [row('a1', 'thinking out loud'), row('a2', 'the answer')],
        stepCount: 2,
        complete: true,
        live: false,
        durationMs: null,
      },
    ];
    const outline = buildTurnOutline(items);
    expect(outline.turnByRowKey.get('turn-activity-a1')).toBe(1);
    expect(outline.turnByRowKey.get('a1')).toBe(1);
    expect(outline.turns[0].answerPreview).toBe('thinking out loud the answer');
  });

  it('skips separators, thinking rows and tool text in the preview', () => {
    const items: TranscriptItem[] = [
      { type: 'separator', date: 'Jan 1', key: 'sep-1' },
      row('u1', 'go', 'user'),
      { type: 'thinking', key: 'thinking' },
      {
        type: 'message',
        key: 'a1',
        message: message('a1', 'reasoning', 'agent'),
      },
      row('a2', 'real answer'),
    ];
    items[3] = {
      type: 'message',
      key: 'a1',
      message: {
        ...message('a1', 'reasoning'),
        message_metadata: { thinking: { source: 'claude' } },
      },
    };
    const outline = buildTurnOutline(items);
    expect(outline.turnByRowKey.get('sep-1')).toBeUndefined();
    expect(outline.turns[0].answerPreview).toBe('real answer');
    expect(outline.turns[0].loaded).toBe(true);
  });
});

describe('turnAnswerPreview', () => {
  it('leaves short text alone', () => {
    expect(turnAnswerPreview('  short   answer ')).toBe('short answer');
  });

  it('truncates at a word boundary with an ellipsis', () => {
    const text = `${'word '.repeat(80)}tail`;
    const preview = turnAnswerPreview(text);
    expect(preview.length).toBeLessThanOrEqual(ANSWER_PREVIEW_CHARS + 1);
    expect(preview.endsWith('…')).toBe(true);
    expect(preview).not.toContain('  ');
  });
});

describe('turnIndexFromMessages', () => {
  it('projects only renderable user messages with ascending numbering', () => {
    const entries = turnIndexFromMessages([
      message('u1', 'first', 'user'),
      message('a1', 'answer'),
      message('u2', 'second', 'human'),
      message('x', 'Waiting for your input...', 'user'),
    ]);
    expect(entries.map((entry) => entry.userMessageId)).toEqual(['u1', 'u2']);
    expect(entries.map((entry) => entry.turnNumber)).toEqual([1, 2]);
    expect(entries.every((entry) => !entry.loaded)).toBe(true);
  });
});

describe('mergeTurnOutline', () => {
  const index = (): TurnOutlineEntry[] => [
    {
      turnNumber: 1,
      userMessageId: 'u1',
      question: 'first',
      answerPreview: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      loaded: false,
    },
    {
      turnNumber: 2,
      userMessageId: 'u2',
      question: 'second',
      answerPreview: '',
      createdAt: '2026-01-02T00:00:00.000Z',
      loaded: false,
    },
  ];

  it('keeps index numbering and fills previews for loaded turns', () => {
    const local: TurnOutline = {
      turns: [
        {
          turnNumber: 1,
          userMessageId: 'u2',
          question: 'second',
          answerPreview: 'loaded answer',
          createdAt: '2026-01-02T00:00:00.000Z',
          loaded: true,
        },
      ],
      turnByRowKey: new Map([
        ['u2', 1],
        ['a2', 1],
      ]),
    };
    const merged = mergeTurnOutline(index(), local);
    expect(merged.turns.map((turn) => turn.turnNumber)).toEqual([1, 2]);
    expect(merged.turns[1]).toMatchObject({
      userMessageId: 'u2',
      answerPreview: 'loaded answer',
      loaded: true,
    });
    expect(merged.turnByRowKey.get('u2')).toBe(2);
    expect(merged.turnByRowKey.get('a2')).toBe(2);
  });

  it('appends local turns the index has not seen yet', () => {
    const local: TurnOutline = {
      turns: [
        {
          turnNumber: 1,
          userMessageId: 'u3',
          question: 'brand new',
          answerPreview: 'fresh',
          createdAt: '2026-01-03T00:00:00.000Z',
          loaded: true,
        },
      ],
      turnByRowKey: new Map([['u3', 1]]),
    };
    const merged = mergeTurnOutline(index(), local);
    expect(merged.turns).toHaveLength(3);
    expect(merged.turns[2]).toMatchObject({
      turnNumber: 3,
      userMessageId: 'u3',
      loaded: true,
    });
    expect(merged.turnByRowKey.get('u3')).toBe(3);
  });

  it('returns the local outline when the index is empty', () => {
    const local: TurnOutline = { turns: [], turnByRowKey: new Map() };
    expect(mergeTurnOutline([], local)).toBe(local);
  });
});

describe('turnForRowKey', () => {
  it('returns the mapped turn', () => {
    const outline: TurnOutline = {
      turns: [
        {
          turnNumber: 4,
          userMessageId: 'u',
          question: '',
          answerPreview: '',
          createdAt: '',
          loaded: true,
        },
      ],
      turnByRowKey: new Map([['a', 4]]),
    };
    expect(turnForRowKey(outline, 'a')).toBe(4);
  });

  it('falls back to the turn before the loaded window for an unmapped row', () => {
    const entry = (turnNumber: number, loaded: boolean): TurnOutlineEntry => ({
      turnNumber,
      userMessageId: `u${turnNumber}`,
      question: '',
      answerPreview: '',
      createdAt: '',
      loaded,
    });
    const outline: TurnOutline = {
      turns: [entry(1, false), entry(79, false), entry(80, true), entry(81, true)],
      turnByRowKey: new Map(),
    };
    expect(turnForRowKey(outline, 'unknown')).toBe(79);
  });

  it('falls back to the first turn when nothing is loaded yet', () => {
    const outline: TurnOutline = {
      turns: [
        {
          turnNumber: 1,
          userMessageId: 'u',
          question: '',
          answerPreview: '',
          createdAt: '',
          loaded: false,
        },
      ],
      turnByRowKey: new Map(),
    };
    expect(turnForRowKey(outline, 'unknown')).toBe(1);
  });
});

describe('resolveActiveTurn', () => {
  const outline: TurnOutline = {
    turns: [1, 2, 3].map((turnNumber) => ({
      turnNumber,
      userMessageId: `u${turnNumber}`,
      question: '',
      answerPreview: '',
      createdAt: '',
      loaded: true,
    })),
    turnByRowKey: new Map([
      ['u1', 1],
      ['u2', 2],
      ['u3', 3],
    ]),
  };

  it('uses the last turn while following the bottom, ignoring the top row', () => {
    expect(resolveActiveTurn(outline, 'u1', true)).toBe(3);
  });

  it('uses the top visible row when the reader scrolled up', () => {
    expect(resolveActiveTurn(outline, 'u2', false)).toBe(2);
  });

  it('falls back to the last turn when no row is measurable', () => {
    expect(resolveActiveTurn(outline, null, false)).toBe(3);
  });
});

describe('formatTurnTimestamp', () => {
  it('formats in local time', () => {
    const date = new Date('2026-12-06T08:05:00.000Z');
    const pad = (value: number) => String(value).padStart(2, '0');
    const expected = `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
      date.getHours(),
    )}:${pad(date.getMinutes())}`;
    expect(formatTurnTimestamp('2026-12-06T08:05:00.000Z')).toBe(expected);
  });

  it('parses a zoneless timestamp as UTC', () => {
    expect(formatTurnTimestamp('2026-12-06T08:05:00')).toBe(
      formatTurnTimestamp('2026-12-06T08:05:00.000Z'),
    );
  });

  it('returns an empty string for invalid input', () => {
    expect(formatTurnTimestamp('nope')).toBe('');
  });
});

describe('turnRailStart', () => {
  it('shows every tick when the list fits the window', () => {
    expect(turnRailStart(1, 5, TURN_RAIL_WINDOW)).toBe(1);
  });

  it('centers the active turn on first use', () => {
    expect(turnRailStart(1, 30, 100)).toBe(30 - TURN_RAIL_RADIUS);
  });

  it('keeps a stable start while the active turn stays comfortable', () => {
    const start = 20;
    expect(turnRailStart(start, start + 2, 100)).toBe(start);
    expect(turnRailStart(start, start + TURN_RAIL_WINDOW - 3, 100)).toBe(start);
  });

  it('clamps at the end of the list', () => {
    const start = turnRailStart(1, 100, 100);
    expect(start).toBe(100 - TURN_RAIL_WINDOW + 1);
    expect(turnsInWindow(100, start)).toEqual({ start, end: 100 });
  });
});

describe('layoutTurnTicks', () => {
  it('uses comfortable spacing when everything fits', () => {
    const layout = layoutTurnTicks(5, 320);
    expect(layout.gap).toBe(6);
    expect(layout.tickHeight).toBe(10);
    expect(layout.totalHeight).toBeLessThanOrEqual(320);
  });

  it('collapses the gap before shrinking ticks', () => {
    const layout = layoutTurnTicks(21, 320);
    expect(layout.gap).toBe(2);
    expect(layout.tickHeight).toBe(10);
  });

  it('shrinks ticks but never below 1.5px', () => {
    const layout = layoutTurnTicks(100, 100);
    expect(layout.gap).toBe(2);
    expect(layout.tickHeight).toBe(1.5);
  });
});

describe('placeTurnPreview', () => {
  it('centers the card on the tick', () => {
    expect(placeTurnPreview(200, 210, 100, 800)).toBe(155);
  });

  it('clamps to the viewport margins', () => {
    expect(placeTurnPreview(0, 10, 100, 300)).toBe(12);
    expect(placeTurnPreview(290, 300, 100, 300)).toBe(188);
  });
});
