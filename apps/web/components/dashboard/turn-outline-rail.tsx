'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import {
  formatTurnTimestamp,
  layoutTurnTicks,
  placeTurnPreview,
  turnRailStart,
  turnsInWindow,
  type TurnOutlineEntry,
} from '@/lib/turn-outline';

/** Height of the rail column; the 21-tick window is laid out inside it. */
const RAIL_HEIGHT = 320;
/** Estimated card height for placement before the real card is measured. */
const PREVIEW_CARD_HEIGHT = 220;
const PREVIEW_MARGIN = 12;

interface TurnOutlineRailProps {
  turns: readonly TurnOutlineEntry[];
  /** 1-based turn number the viewport is showing. */
  activeTurn: number;
  /** User message id of a turn whose jump is still in flight. */
  pendingTurnId?: string | null;
  onJump: (turn: TurnOutlineEntry) => void;
}

interface PreviewAnchor {
  turn: TurnOutlineEntry;
  top: number;
  right: number;
}

function tickBarClass(active: boolean, pending: boolean): string {
  if (pending) return 'w-[18px] bg-sky-500 animate-pulse';
  if (active) return 'w-[18px] bg-foreground';
  return 'w-2 bg-border';
}

export function TurnOutlineRail({
  turns,
  activeTurn,
  pendingTurnId = null,
  onJump,
}: TurnOutlineRailProps) {
  const [windowStart, setWindowStart] = useState(1);
  const [preview, setPreview] = useState<PreviewAnchor | null>(null);
  const railRef = useRef<HTMLDivElement>(null);

  const closePreview = useCallback(() => setPreview(null), []);

  // Slide the 21-tick window only when the active turn nears its edge, so the
  // rail does not visibly reshuffle on every small scroll.
  useEffect(() => {
    setWindowStart((previous) => turnRailStart(previous, activeTurn, turns.length));
  }, [activeTurn, turns.length]);

  useEffect(() => {
    if (!preview) return;
    window.addEventListener('scroll', closePreview, true);
    window.addEventListener('resize', closePreview);
    window.addEventListener('keydown', closePreview);
    return () => {
      window.removeEventListener('scroll', closePreview, true);
      window.removeEventListener('resize', closePreview);
      window.removeEventListener('keydown', closePreview);
    };
  }, [preview, closePreview]);

  const windowRange = turnsInWindow(turns.length, windowStart);
  const visibleTurns = useMemo(
    () => turns.slice(windowRange.start - 1, windowRange.end),
    [turns, windowRange.start, windowRange.end],
  );
  const tickLayout = layoutTurnTicks(visibleTurns.length, RAIL_HEIGHT);

  if (turns.length < 2) return null;

  const openPreview = (event: ReactMouseEvent<HTMLButtonElement>, turn: TurnOutlineEntry) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setPreview({
      turn,
      top: placeTurnPreview(
        rect.top,
        rect.bottom,
        PREVIEW_CARD_HEIGHT,
        window.innerHeight,
        PREVIEW_MARGIN,
      ),
      right: Math.max(PREVIEW_MARGIN, window.innerWidth - rect.left + PREVIEW_MARGIN),
    });
  };

  return (
    <div
      ref={railRef}
      className="pointer-events-none absolute right-1.5 top-1/2 z-20 -translate-y-1/2"
      data-turn-rail=""
    >
      <div
        className="pointer-events-auto flex flex-col items-end justify-center"
        style={{ height: RAIL_HEIGHT }}
        onPointerLeave={closePreview}
      >
        {visibleTurns.map((turn, index) => {
          const active = turn.turnNumber === activeTurn;
          const pending = pendingTurnId !== null && turn.userMessageId === pendingTurnId;
          return (
            <button
              key={turn.userMessageId}
              type="button"
              onClick={() => {
                closePreview();
                onJump(turn);
              }}
              onMouseEnter={(event) => openPreview(event, turn)}
              onFocus={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setPreview({
                  turn,
                  top: placeTurnPreview(
                    rect.top,
                    rect.bottom,
                    PREVIEW_CARD_HEIGHT,
                    window.innerHeight,
                    PREVIEW_MARGIN,
                  ),
                  right: Math.max(PREVIEW_MARGIN, window.innerWidth - rect.left + PREVIEW_MARGIN),
                });
              }}
              onBlur={closePreview}
              aria-label={`跳转到第 ${turn.turnNumber} 轮`}
              aria-current={active ? 'true' : undefined}
              className="group flex cursor-pointer items-center justify-end focus:outline-none"
              // Fill the whole slot (including the visual gap) so every
              // vertical pixel of the rail maps to a turn instead of leaving
              // dead bands between ticks.
              style={{
                height:
                  index === visibleTurns.length - 1
                    ? tickLayout.tickHeight
                    : tickLayout.tickHeight + tickLayout.gap,
              }}
            >
              <span
                className={`rounded-full transition-all duration-150 group-hover:w-[22px] ${tickBarClass(active, pending)}`}
                style={{ height: Math.max(1.5, tickLayout.tickHeight) }}
              />
            </button>
          );
        })}
      </div>

      {preview && (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-30 w-80 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-xl"
          style={{ top: preview.top, right: preview.right }}
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-foreground">
              第 {preview.turn.turnNumber} 轮
            </span>
            <span className="text-[11px] text-muted-foreground">
              {formatTurnTimestamp(preview.turn.createdAt)}
            </span>
          </div>
          <div className="mt-1.5 line-clamp-3 whitespace-pre-wrap break-words text-xs text-foreground/90">
            {preview.turn.question || '（无提问内容）'}
          </div>
          <div className="my-2 border-t border-border" />
          {preview.turn.loaded && preview.turn.answerPreview ? (
            <div className="line-clamp-4 whitespace-pre-wrap break-words text-xs text-muted-foreground">
              {preview.turn.answerPreview}
            </div>
          ) : (
            <div className="text-xs text-muted-foreground">
              点击跳转后加载回答
            </div>
          )}
        </div>
      )}
    </div>
  );
}
