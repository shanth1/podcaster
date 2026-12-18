import type { Desk, Sharing } from './api';

// A response for one control can carry an older snapshot of another control.
export function mergeSharing(desk: Desk, snapshot: Sharing): Desk {
  const previous = desk.sharing;
  const call =
    previous && previous.call.revision > snapshot.call.revision
      ? previous.call
      : snapshot.call;
  const viewers =
    previous && previous.viewers.revision > snapshot.viewers.revision
      ? previous.viewers
      : snapshot.viewers;
  return {
    ...desk,
    call: call.id,
    callRevision: call.revision,
    participants: call.guests,
    sharing: { ...snapshot, call, viewers },
  };
}

export function mergeDesk(current: Desk | undefined, incoming: Desk): Desk {
  if (!current || current.call !== incoming.call) return incoming;
  const previous = current.mix;
  const next = incoming.mix;
  const mix =
    previous.revision > next.revision ||
    // A new broadcast starts with no applied mix, even in the same call.
    (previous.revision === next.revision &&
      next.applied !== 0 &&
      previous.applied > next.applied)
      ? previous
      : next;
  const desk = {
    ...incoming,
    mix,
    layouts: mix === previous ? current.layouts : incoming.layouts,
  };
  return current.sharing && incoming.sharing
    ? mergeSharing({ ...desk, sharing: current.sharing }, incoming.sharing)
    : desk;
}
