/**
 * Which AskUserQuestion panels have already been answered.
 *
 * A panel is answered once a real user message follows it. A still-queued user
 * message does not count: the agent has not received it yet, so the panel must
 * stay interactive even if the browser re-mounted the virtualized row.
 */

import type { MessageResponse } from '@/lib/backend-api';
import { parseAskUserQuestionPayload } from '@/components/dashboard/ask-user-question-panel';
import { isPendingQueueStatus, parseQueuePayload } from '@/components/dashboard/queue-status';
import { isUserMessage } from '@/lib/turn-folding';

export function answeredAskUserQuestionIds(
  messages: readonly MessageResponse[],
): Set<string> {
  const answered = new Set<string>();
  let pending: string[] = [];

  for (const message of messages) {
    if (isUserMessage(message)) {
      const queue = parseQueuePayload(message);
      if (isPendingQueueStatus(queue?.status)) continue;
      for (const id of pending) answered.add(id);
      pending = [];
      continue;
    }
    if (parseAskUserQuestionPayload(message) !== null) {
      pending.push(message.id);
    }
  }
  return answered;
}
