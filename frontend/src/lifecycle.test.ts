import { describe, expect, it } from 'vitest';
import { initialLifecycle, reduceLifecycle } from './lifecycle';

describe('call lifecycle', () => {
  it('keeps a temporary reconnect separate from a terminal disconnect', () => {
    const connected = reduceLifecycle(initialLifecycle, { type: 'connected' });
    const reconnecting = reduceLifecycle(connected, { type: 'reconnecting' });
    expect(reconnecting).toEqual({ phase: 'reconnecting' });
    expect(reduceLifecycle(reconnecting, { type: 'connected' })).toEqual({
      phase: 'connected',
    });
  });

  it('does not resurrect a terminal kick with a late media event', () => {
    const ended = reduceLifecycle(
      { phase: 'connected' },
      { type: 'ended', reason: 'kicked' }
    );
    expect(reduceLifecycle(ended, { type: 'reconnecting' })).toBe(ended);
    expect(reduceLifecycle(ended, { type: 'connected' })).toBe(ended);
    expect(reduceLifecycle(ended, { type: 'joining' })).toBe(ended);
  });

  it('requires an explicit reset before another join', () => {
    const ended = reduceLifecycle(
      { phase: 'reconnecting' },
      { type: 'ended', reason: 'network_failed' }
    );
    const reset = reduceLifecycle(ended, { type: 'left' });
    expect(reset).toEqual(initialLifecycle);
    expect(reduceLifecycle(reset, { type: 'joining' })).toEqual({
      phase: 'joining',
    });
  });

  it('ignores a reconnect event before a confirmed connection', () => {
    const joining = reduceLifecycle(initialLifecycle, { type: 'joining' });
    expect(reduceLifecycle(joining, { type: 'reconnecting' })).toBe(joining);
  });
});
