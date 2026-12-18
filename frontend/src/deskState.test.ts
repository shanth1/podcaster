import { describe, expect, it } from 'vitest';
import type { Desk, Sharing } from './api';
import { mergeDesk, mergeSharing } from './deskState';

const sharing: Sharing = {
  call: { id: 'a', capacity: 8, guests: [], invitations: [], revision: 3 },
  viewers: { mode: 'code', sessions: 1, revision: 7 },
  permanentKey: true,
};
const desk: Desk = {
  call: 'a',
  sharing,
  viewers: 1,
  record: 'writing',
  mix: {
    scene: 'grid',
    sources: [],
    engine: 'auto',
    actual: '',
    effect: '',
    levels: { host: 100 },
    revision: 4,
    applied: 4,
    fallback: false,
  },
};
describe('independent desk revisions', () => {
  it('keeps a newer viewer policy when a guest mutation completes late', () => {
    const result = mergeSharing(desk, {
      ...sharing,
      call: { ...sharing.call, revision: 4 },
      viewers: { mode: 'open', revision: 6, sessions: 0 },
    });
    expect(result.sharing?.viewers).toEqual(sharing.viewers);
    expect(result.callRevision).toBe(4);
  });
  it('accepts a viewer change without restoring removed guests or losing applied gain', () => {
    const result = mergeDesk(desk, {
      ...desk,
      mix: { ...desk.mix, applied: 3 },
      sharing: {
        ...sharing,
        call: { ...sharing.call, revision: 2 },
        viewers: { mode: 'open', revision: 8, sessions: 1 },
      },
    });
    expect(result.sharing?.viewers.mode).toBe('open');
    expect(result.callRevision).toBe(3);
    expect(result.mix.applied).toBe(4);
  });
  it('waits for the renderer to apply the same mix on a new broadcast', () => {
    const restarted = { ...desk, mix: { ...desk.mix, applied: 0 } };
    expect(mergeDesk(desk, restarted).mix.applied).toBe(0);
  });
  it('resets revisions after process restart and drops private sharing on loss of rights', () => {
    const next = {
      ...desk,
      call: 'b',
      mix: { ...desk.mix, revision: 1, applied: 0 },
    };
    expect(mergeDesk(desk, next)).toEqual(next);
    expect(
      mergeDesk(desk, { ...desk, sharing: undefined }).sharing
    ).toBeUndefined();
  });
});
