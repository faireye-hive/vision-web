import type { KeychainResponse } from './keychain';

type Keychain = NonNullable<Window['hive_keychain']>;
type Callback = (response: KeychainResponse) => void;
const DISCOVERY_LIMIT = 3;
const MAX_PENDING = 64;

/**
 * The Hive Keychain content script still runs in its extension context when
 * the page CSP blocks the external bridge script it tries to insert. Use only
 * the public DOM event protocol for the commands Nebulosa already supports:
 * https://github.com/hive-keychain/hive-keychain-extension/blob/ff700b9/public/hive_keychain.js
 *
 * Prefer a native provider if the browser permits it. This bridge never
 * installs a global, requests keys, signs on its own or retries a transaction.
 */
export function createKeychainDetector(host: Window, doc: Document) {
  let attempts = 0;
  let lastAttempt = -Infinity;
  let ready = false;
  // Stay away from the native bridge's small sequential IDs if it arrives late.
  let next = 0x40000000 + (host.crypto.getRandomValues(new Uint32Array(1))[0] & 0x1fffffff);
  const pending = new Map<number, Callback>();

  const receive = (event: MessageEvent) => {
    if (event.origin !== host.location.origin || event.source !== host
      || !event.data || typeof event.data !== 'object') return;
    if (event.data.type === 'hive_keychain_handshake' && attempts > 0) {
      ready = true;
      return;
    }
    if (event.data.type !== 'hive_keychain_response') return;
    const response: KeychainResponse | undefined = event.data.response;
    if (!response || !Number.isSafeInteger(response.request_id) || typeof response.success !== 'boolean') return;
    const callback = pending.get(response.request_id!);
    if (!callback) return;
    pending.delete(response.request_id!);
    callback(response);
  };
  host.addEventListener('message', receive);

  const request = (fields: Record<string, unknown>, callback: Callback) => {
    if (pending.size >= MAX_PENDING) {
      callback({ success: false, error: 'Too many pending Keychain requests. Resolve them before trying again.' });
      return;
    }
    const request_id = next++;
    pending.set(request_id, callback);
    try {
      doc.dispatchEvent(new CustomEvent('swRequest_hive', { detail: { ...fields, request_id } }));
    } catch {
      pending.delete(request_id);
      callback({ success: false, error: 'Could not contact Hive Keychain.' });
    }
  };

  const fallback: Keychain = {
    requestSignBuffer: (username, message, method, cb) =>
      request({ type: 'signBuffer', username, message, method }, cb),
    requestVote: (username, permlink, author, weight, cb) =>
      request({ type: 'vote', username, permlink, author, weight }, cb),
    requestPost: (username, title, body, parent_perm, parent_username, json_metadata, permlink, comment_options, cb) =>
      request({ type: 'post', username, title, body, parent_perm, parent_username, json_metadata, permlink, comment_options }, cb),
    requestCustomJson: (username, id, method, json, display_msg, cb) =>
      request({ type: 'custom', username, id, method, json, display_msg }, cb),
    requestTransfer: (username, to, amount, memo, currency, cb, enforce = false) =>
      request({ type: 'transfer', username, to, amount, memo, currency, enforce }, cb),
    requestBroadcast: (username, operations, method, cb) =>
      request({ type: 'broadcast', username, operations, method }, cb),
    requestEncodeMessage: (username, receiver, message, method, cb) =>
      request({ type: 'encode', username, receiver, message, method }, cb),
    requestVerifyKey: (username, message, method, cb) =>
      request({ type: 'decode', username, message, method }, cb),
  };

  return {
    get(probeAgain = false): Keychain | undefined {
      if (host.hive_keychain) return host.hive_keychain;
      if (ready) return fallback;
      const now = Date.now();
      if ((probeAgain || attempts < DISCOVERY_LIMIT) && now - lastAttempt > 500) {
        attempts++;
        lastAttempt = now;
        // Discovery does not ask the wallet to sign anything.
        doc.dispatchEvent(new CustomEvent('swHandshake_hive'));
      }
      return undefined;
    },
  };
}

let detector: ReturnType<typeof createKeychainDetector> | undefined;
export function getHiveKeychain(probeAgain = false): Keychain | undefined {
  if (typeof window === 'undefined') return undefined;
  if (window.hive_keychain) return window.hive_keychain;
  if (typeof document === 'undefined' || !window.addEventListener || !window.crypto?.getRandomValues) return undefined;
  detector ??= createKeychainDetector(window, document);
  return detector.get(probeAgain);
}
