/**
 * Sidebar row indicators.
 *
 * The awaiting-input dot marks a session that is waiting on *me*: not someone
 * else's shared session, and not the one already open (where the prompt is
 * visible, so a dot would be redundant).
 */

export interface AwaitingInputDotInput {
  id: string;
  status: string;
  /** True for a session shared with us but owned by someone else. */
  foreign: boolean;
  selectedInstanceId: string | null;
}

export function showsAwaitingInputDot({
  id,
  status,
  foreign,
  selectedInstanceId,
}: AwaitingInputDotInput): boolean {
  return status === 'AWAITING_INPUT' && !foreign && id !== selectedInstanceId;
}
