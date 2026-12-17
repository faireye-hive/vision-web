import { afterEach, describe, expect, it, vi } from 'vitest';
import { KeychainService } from './keychain';

const post = () => KeychainService.postComment('viewer', 'author', 'article', 'Public fixture comment');

describe('Keychain comment identity and failures', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses the app-generated permlink rather than any returned substitute', async () => {
    let publishedPermlink: string | undefined;
    vi.stubGlobal('window', { hive_keychain: { requestPost: (...args: any[]) => {
      publishedPermlink = args[6];
      args[8]({ success: true, permlink: 'not-the-requested-permlink', result: { id: 'tx-fixture' } });
    } } });
    const result = await post();
    expect(result).toEqual({ success: true, permlink: publishedPermlink, result: { id: 'tx-fixture' } });
    expect(publishedPermlink).toMatch(/^re-author-[0-9]+$/);
  });

  it('preserves a refusal and does not invent a published reply', async () => {
    vi.stubGlobal('window', { hive_keychain: { requestPost: (...args: any[]) => args[8]({ success: false, error: 'Refused' }) } });
    expect(await post()).toEqual({ success: false, error: 'Refused' });
  });

  it.each([undefined, null, {}, { success: 'yes' }])('treats a malformed callback %j as unconfirmed', async response => {
    vi.stubGlobal('window', { hive_keychain: { requestPost: (...args: any[]) => args[8](response) } });
    expect(await post()).toEqual({ success: false, error: expect.stringMatching(/did not confirm/) });
  });

  it('handles a missing or throwing extension without a false success', async () => {
    vi.stubGlobal('window', {});
    expect(await post()).toEqual({ success: false, error: expect.stringMatching(/requires Hive Keychain/) });
    vi.stubGlobal('window', { hive_keychain: { requestPost: () => { throw new Error('extension disappeared'); } } });
    expect(await post()).toEqual({ success: false, error: expect.stringMatching(/could not complete/) });
  });
});
