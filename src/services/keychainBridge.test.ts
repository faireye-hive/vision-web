import { describe, expect, it, vi } from 'vitest';
import { createKeychainDetector } from './keychainBridge';

const origin = 'https://neb.test';
function frame() {
  const events: CustomEvent[] = [];
  let receive!: (event: MessageEvent) => void;
  const host = {
    location: { origin },
    crypto: globalThis.crypto,
    hive_keychain: undefined as Window['hive_keychain'],
    addEventListener: (_type: string, handler: typeof receive) => { receive = handler; },
  };
  const doc = { dispatchEvent: (event: CustomEvent) => { events.push(event); return true; } };
  const bridge = createKeychainDetector(host as unknown as Window, doc as unknown as Document);
  const post = (data: unknown, changes: Partial<MessageEvent> = {}) => {
    receive({ source: host, origin, data, ...changes } as MessageEvent);
  };
  return { events, host, bridge, post };
}
describe('same-origin Hive Keychain compatibility', () => {
  it('discovers without requesting a wallet operation and rejects other windows/origins', () => {
    const { events, bridge, post } = frame();
    expect(bridge.get()).toBeUndefined();
    expect(events.map(e => e.type)).toEqual(['swHandshake_hive']);
    const handshake = { type: 'hive_keychain_handshake' };
    post(handshake, { origin: 'https://other.test' });
    post(handshake, { source: null });
    expect(bridge.get()).toBeUndefined();
    post(handshake);
    expect(bridge.get()?.requestSignBuffer).toBeTypeOf('function');
  });

  it('preserves request field names and accepts only one matching same-origin reply', () => {
    const { events, bridge, post } = frame();
    bridge.get();
    post({ type: 'hive_keychain_handshake' });
    const cb = vi.fn();
    bridge.get()?.requestPost?.('alice', '', 'Benign fixture', 'post', 'bob', '{}', 'reply', '', cb);
    expect(events.at(-1)?.type).toBe('swRequest_hive');
    const request = events.at(-1)?.detail;
    expect(request).toMatchObject({ type: 'post', parent_username: 'bob', parent_perm: 'post', permlink: 'reply', body: 'Benign fixture' });
    post({ type: 'hive_keychain_response', response: { request_id: request.request_id + 1, success: true } });
    post({ type: 'hive_keychain_response', response: { request_id: request.request_id, success: true } }, { source: null });
    post(null);
    expect(cb).not.toHaveBeenCalled();
    const rejected = { request_id: request.request_id, success: false, error: 'Fixture cancelled' };
    post({ type: 'hive_keychain_response', response: rejected });
    post({ type: 'hive_keychain_response', response: rejected });
    expect(cb).toHaveBeenCalledExactlyOnceWith(rejected);
  });

  it('prefers the native API without discovery traffic', () => {
    const { host, events, bridge } = frame();
    host.hive_keychain = { requestSignBuffer: vi.fn() };
    expect(bridge.get()).toBe(host.hive_keychain);
    expect(events).toEqual([]);
  });
});
