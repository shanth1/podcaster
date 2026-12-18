import type { ConnectionPhase, EndReason } from './media';

export type Lifecycle = {
  phase: ConnectionPhase;
  reason?: EndReason;
};

export type LifecycleEvent =
  | { type: 'joining' }
  | { type: 'connected' }
  | { type: 'reconnecting' }
  | { type: 'left' }
  | { type: 'ended'; reason: EndReason };

export const initialLifecycle: Lifecycle = { phase: 'idle' };

export function reduceLifecycle(
  state: Lifecycle,
  event: LifecycleEvent
): Lifecycle {
  if (state.phase === 'ended' && event.type !== 'left') return state;
  switch (event.type) {
    case 'joining':
      return { phase: 'joining' };
    case 'connected':
      return { phase: 'connected' };
    case 'reconnecting':
      return state.phase === 'connected' ? { phase: 'reconnecting' } : state;
    case 'ended':
      return { phase: 'ended', reason: event.reason };
    case 'left':
      return initialLifecycle;
  }
}
