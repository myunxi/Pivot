/**
 * Turn outline: one rail tick per user turn, with the transcript row ranges
 * each turn owns. Built from the rows on screen (labels, previews) and merged
 * with the session's full user-turn index from the backend (turn count and
 * numbering even when earlier history is not loaded).
 */

import type { MessageResponse } from '@/lib/backend-api';
import { getMessageVisibleText } from '@/components/dashboard/chat-message-item';
import { parseAskUserQuestionPayload } from '@/components/dashboard/ask-user-question-panel';
import { parseThinkingPayload } from '@/components/dashboard/thinking-card';
import { isToolUseContent } from '@/components/dashboard/tool-use-parsing';
import { shouldHideControlMessage } from '@/lib/session-control-messages';
import { isUserMessage, type TranscriptItem } from '@/lib/turn-folding';

export const ANSWER_PREVIEW_CHARS = 240;
export const TURN_RAIL_RADIUS = 10;
export const TURN_RAIL_EDGE = 2;
export const TURN_RAIL_WINDOW = TURN_RAIL_RADIUS * 2 + 1;

export interface TurnOutlineEntry {
  /** 1-based turn number. */
  turnNumber: number;
  userMessageId: string;
  question: string;
  answerPreview: string;
  createdAt: string;
  /** Whether the turn's transcript rows are on screen. */
  loaded: boolean;
}

export interface TurnOutline {
  turns: TurnOutlineEntry[];
  /** Transcript row key -> turn number (1-based). */
  turnByRowKey: Map<string, number>;
}

/** Message ids carried by a transcript row, including folded children. */
export function itemMessageIds(item: TranscriptItem): string[] {
  switch (item.type) {
    case 'message':
      return [item.message.id];
    case 'tool-group':
    case 'subagent-group':
      return item.messages.map((message) => message.id);
    case 'turn-activity':
      return item.items.flatMap(itemMessageIds);
    default:
      return [];
  }
}

function isRenderableMessage(message: MessageResponse): boolean {
  return (
    message.content.trim() !== 'Waiting for your input...' &&
    !shouldHideControlMessage(message)
  );
}

/** True for plain agent prose, the only text a turn preview quotes. */
function isAnswerProse(message: MessageResponse): boolean {
  if (isUserMessage(message)) return false;
  if (parseAskUserQuestionPayload(message) !== null) return false;
  if (parseThinkingPayload(message)) return false;
  return !isToolUseContent(getMessageVisibleText(message));
}

/** Collapse whitespace and cut a preview at a word boundary where possible. */
export function turnAnswerPreview(text: string, max = ANSWER_PREVIEW_CHARS): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const head = clean.slice(0, max);
  const boundary = head.lastIndexOf(' ');
  const cut = boundary > max * 0.6 ? head.slice(0, boundary) : head;
  return `${cut.trimEnd()}…`;
}

function visibleMessageText(message: MessageResponse): string {
  const visible = getMessageVisibleText(message).trim();
  return visible || message.content.trim();
}

function collectItem(
  item: TranscriptItem,
  turnNumber: number,
  map: Map<string, number>,
  previewParts: string[],
): void {
  map.set(item.key, turnNumber);
  switch (item.type) {
    case 'message':
      map.set(item.message.id, turnNumber);
      if (isAnswerProse(item.message)) {
        previewParts.push(visibleMessageText(item.message));
      }
      break;
    case 'tool-group':
    case 'subagent-group':
      for (const message of item.messages) map.set(message.id, turnNumber);
      break;
    case 'turn-activity':
      for (const child of item.items) {
        collectItem(child, turnNumber, map, previewParts);
      }
      break;
    default:
      break;
  }
}

/** Build the outline from the rows currently rendered in the transcript. */
export function buildTurnOutline(items: readonly TranscriptItem[]): TurnOutline {
  const turns: TurnOutlineEntry[] = [];
  const turnByRowKey = new Map<string, number>();
  let current: TurnOutlineEntry | null = null;
  let previewParts: string[] = [];

  const closeTurn = () => {
    if (!current) return;
    current.answerPreview = turnAnswerPreview(previewParts.join(' '));
    previewParts = [];
  };

  for (const item of items) {
    if (item.type === 'message' && isUserMessage(item.message)) {
      closeTurn();
      current = {
        turnNumber: turns.length + 1,
        userMessageId: item.message.id,
        question: visibleMessageText(item.message),
        answerPreview: '',
        createdAt: item.message.created_at,
        loaded: true,
      };
      turns.push(current);
      turnByRowKey.set(item.key, current.turnNumber);
      turnByRowKey.set(item.message.id, current.turnNumber);
      continue;
    }
    if (!current) continue;
    collectItem(item, current.turnNumber, turnByRowKey, previewParts);
  }
  closeTurn();

  return { turns, turnByRowKey };
}

/**
 * Project the backend's user-turn index (page 1 = newest-first or oldest-first
 * per the endpoint) into outline entries. Messages the transcript would not
 * render are skipped so numbering matches the rail built on screen.
 */
export function turnIndexFromMessages(
  messages: readonly MessageResponse[],
): TurnOutlineEntry[] {
  const entries: TurnOutlineEntry[] = [];
  for (const message of messages) {
    if (!isRenderableMessage(message) || !isUserMessage(message)) continue;
    entries.push({
      turnNumber: entries.length + 1,
      userMessageId: message.id,
      question: visibleMessageText(message),
      answerPreview: '',
      createdAt: message.created_at,
      loaded: false,
    });
  }
  return entries;
}

/**
 * Merge the session index with the local window. The index fixes turn count
 * and numbering; loaded turns contribute previews and row mappings. Local
 * turns the index has not caught up with are appended.
 */
export function mergeTurnOutline(
  index: readonly TurnOutlineEntry[],
  local: TurnOutline,
): TurnOutline {
  if (index.length === 0) return local;

  const localByUser = new Map(local.turns.map((turn) => [turn.userMessageId, turn]));
  const merged: TurnOutlineEntry[] = index.map((entry) => {
    const match = localByUser.get(entry.userMessageId);
    return {
      ...entry,
      question: entry.question || match?.question || '',
      answerPreview: match?.answerPreview ?? '',
      createdAt: entry.createdAt || match?.createdAt || '',
      loaded: match?.loaded ?? false,
    };
  });

  const localTurnToMerged = new Map<number, number>();
  for (const entry of index) {
    const match = localByUser.get(entry.userMessageId);
    if (match) localTurnToMerged.set(match.turnNumber, entry.turnNumber);
  }
  for (const turn of local.turns) {
    if (localByUser.get(turn.userMessageId) !== turn) continue;
    if (index.some((entry) => entry.userMessageId === turn.userMessageId)) continue;
    const turnNumber = merged.length + 1;
    merged.push({ ...turn, turnNumber, loaded: true });
    localTurnToMerged.set(turn.turnNumber, turnNumber);
  }

  const turnByRowKey = new Map<string, number>();
  for (const [key, localTurn] of local.turnByRowKey) {
    const turnNumber = localTurnToMerged.get(localTurn);
    if (turnNumber !== undefined) turnByRowKey.set(key, turnNumber);
  }

  return { turns: merged, turnByRowKey };
}

/**
 * Turn owning a row. Unmapped rows sit above the first user message that is on
 * screen: either the tail of the turn just before the loaded window, or a
 * preamble before turn one. Fall back to that preceding turn rather than
 * jumping to the session's first turn, which may be thousands of rows away.
 */
export function turnForRowKey(outline: TurnOutline, key: string): number {
  const mapped = outline.turnByRowKey.get(key);
  if (mapped !== undefined) return mapped;
  const firstLoaded = outline.turns.find((turn) => turn.loaded);
  if (!firstLoaded) return outline.turns[0]?.turnNumber ?? 0;
  return firstLoaded.turnNumber > 1
    ? firstLoaded.turnNumber - 1
    : firstLoaded.turnNumber;
}

/**
 * 1-based turn the viewport should highlight: the last turn while following
 * the bottom, otherwise the turn owning `touchedKey` (the top visible row).
 * Both writers of `activeTurn` go through this so they cannot disagree.
 */
export function resolveActiveTurn(
  outline: TurnOutline,
  touchedKey: string | null,
  followingBottom: boolean,
): number {
  const lastTurn = outline.turns[outline.turns.length - 1]?.turnNumber ?? 0;
  if (followingBottom) return lastTurn;
  return touchedKey ? turnForRowKey(outline, touchedKey) : lastTurn;
}

const HAS_TIMEZONE = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/** `MM-DD HH:mm` in the viewer's timezone; zoneless input parses as UTC. */
export function formatTurnTimestamp(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const parsed = new Date(HAS_TIMEZONE.test(trimmed) ? trimmed : `${trimmed}Z`);
  const time = parsed.getTime();
  if (!Number.isFinite(time)) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(
    parsed.getHours(),
  )}:${pad(parsed.getMinutes())}`;
}

/**
 * First turn number shown in the 21-tick rail window. The window keeps the
 * active tick at least `TURN_RAIL_EDGE` ticks away from its edges, shifting
 * only when the active turn leaves that comfortable range.
 */
export function turnRailStart(
  previousStart: number,
  activeTurn: number,
  turnCount: number,
): number {
  if (turnCount <= TURN_RAIL_WINDOW) return 1;
  const maxStart = turnCount - TURN_RAIL_WINDOW + 1;
  const clamp = (value: number) => Math.min(Math.max(value, 1), maxStart);
  const previous = Number.isFinite(previousStart) ? clamp(previousStart) : 1;
  const comfortableStart = previous + TURN_RAIL_EDGE;
  const comfortableEnd = previous + TURN_RAIL_WINDOW - 1 - TURN_RAIL_EDGE;
  if (activeTurn >= comfortableStart && activeTurn <= comfortableEnd) return previous;
  return clamp(activeTurn - TURN_RAIL_RADIUS);
}

export interface TurnWindow {
  start: number;
  end: number;
}

/** Inclusive turn-number range rendered for a given window start. */
export function turnsInWindow(turnCount: number, start: number): TurnWindow {
  const boundedStart = Math.max(1, Math.min(start, Math.max(1, turnCount)));
  return {
    start: boundedStart,
    end: Math.min(turnCount, boundedStart + TURN_RAIL_WINDOW - 1),
  };
}

export interface TurnTickLayout {
  tickHeight: number;
  gap: number;
  totalHeight: number;
}

/** Lay ticks out in the available height: shrink gaps first, then ticks. */
export function layoutTurnTicks(
  turnCount: number,
  availableHeight: number,
): TurnTickLayout {
  const count = Math.max(1, turnCount);
  const height = Math.max(0, availableHeight);
  const preferredTick = 10;
  const preferredGap = 6;
  const minGap = 2;
  const minTick = 1.5;

  let gap = preferredGap;
  let tickHeight = preferredTick;
  if (count * tickHeight + (count - 1) * gap > height) {
    gap = minGap;
    if (count * tickHeight + (count - 1) * gap > height) {
      tickHeight = (height - (count - 1) * gap) / count;
      if (tickHeight < minTick) tickHeight = minTick;
    }
  }
  return {
    tickHeight,
    gap,
    totalHeight: count * tickHeight + (count - 1) * gap,
  };
}

/** Top for a fixed-position preview card anchored to a tick's rect. */
export function placeTurnPreview(
  anchorTop: number,
  anchorBottom: number,
  cardHeight: number,
  viewportHeight: number,
  margin = 12,
): number {
  const maxTop = Math.max(margin, viewportHeight - cardHeight - margin);
  const centered = (anchorTop + anchorBottom) / 2 - cardHeight / 2;
  return Math.min(Math.max(centered, margin), maxTop);
}
