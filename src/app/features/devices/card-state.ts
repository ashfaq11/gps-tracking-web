import { statusOf } from '../../core/format';

/** What a vehicle card's coloured edge says: moving, halted, seen recently, not updating, or offline. */
export type CardState = 'moving' | 'halted' | 'idle' | 'stale' | 'offline';

/**
 * The state of one vehicle for its card edge, from the same freshness rule the status badge uses:
 * reporting now means moving, or halted when the vehicle has been stopped since `halted_since`.
 */
export function cardState(lastSeen: string | null | undefined, haltedSince: string | null | undefined, now = Date.now()): CardState {
  const status = statusOf(lastSeen, now);
  if (status === 'live') {
    return haltedSince ? 'halted' : 'moving';
  }
  return status;
}
