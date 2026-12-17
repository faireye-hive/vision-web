import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('dompurify', () => ({ default: { addHook: vi.fn() } }));

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal('window', { location: { protocol: 'https:' }, dispatchEvent: vi.fn(), addEventListener: vi.fn() });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Hive RPC failure handling', () => {
  it('deduplicates a failed call, handles its cleanup rejection and allows retry', async () => {
    const { hiveRpcCall } = await import('./hiveApi');
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error('Offline'));
    vi.stubGlobal('fetch', fetchMock);
    const node = 'https://unavailable.example';
    const results = await Promise.allSettled([
      hiveRpcCall('condenser_api.get_version', [], node),
      hiveRpcCall('condenser_api.get_version', [], node),
    ]);
    expect(results.map(result => result.status)).toEqual(['rejected', 'rejected']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // An ignored .finally() would emit an unhandled rejection on this tick.
    await vi.advanceTimersByTimeAsync(0);
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ result: 'recovered' }) });
    await expect(hiveRpcCall('condenser_api.get_version', [], node)).resolves.toBe('recovered');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shares concurrent pings, aborts after five seconds and permits another ping', async () => {
    const { pingNode, NODE_PING_TIMEOUT_MS } = await import('./hiveApi');
    let signal!: AbortSignal;
    const fetchMock = vi.fn((_url, init) => {
      signal = init.signal;
      return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const url = 'https://slow.example';
    const first = pingNode(url);
    const second = pingNode(url);
    expect(first).toBe(second);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(NODE_PING_TIMEOUT_MS);
    expect(await first).toBe(-1);
    expect(await second).toBe(-1);
    expect(signal.aborted).toBe(true);
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ result: { blockchain_version: '1.0' } }) });
    expect(await pingNode(url)).toBeGreaterThanOrEqual(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not report a JSON-RPC error response as a healthy node', async () => {
    const { pingNode } = await import('./hiveApi');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ error: { message: 'Unavailable' } }) }));
    expect(await pingNode('https://failed.example')).toBe(-1);
  });
});

describe('discussion recovery', () => {
  const primary = 'https://api.hive.blog';
  const alternate = 'https://api.deathwing.me';
  const post = (author: string, permlink: string, children = 0, parent_author = '', parent_permlink = '') => ({
    author, permlink, children, parent_author, parent_permlink, body: permlink, created: '2026-12-17T05:52:00',
  });
  const root = post('writer', 'article');
  const one = post('reader-one', 'first', 0, 'writer', 'article');
  const two = post('reader-two', 'second', 0, 'writer', 'article');
  const nested = post('reader-two', 'nested', 0, 'reader-one', 'first');
  const rootOnly = { 'writer/article': root };
  function rpc(handler: (method: string, params: any, node: string) => unknown | Promise<unknown>) {
    const fetchMock = vi.fn(async (url, init) => {
      const { method, params } = JSON.parse(init.body);
      return { ok: true, json: async () => ({ result: await handler(method, params, String(url)) }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('rechecks a cached zero-child thread when the article advertises a reply', async () => {
    const { getDiscussion } = await import('./hiveApi');
    const calls = rpc((method) => method === 'bridge.get_discussion' ? rootOnly : [one]);
    await expect(getDiscussion('writer', 'article')).resolves.not.toHaveProperty('reader-one/first');
    const complete = await getDiscussion('writer', 'article', false, { expectedChildren: 1 });
    expect(complete['reader-one/first'].body).toBe('first');
    expect(complete['writer/article'].replies).toEqual(['reader-one/first']);
    expect(await getDiscussion('writer', 'article')).toEqual(complete);
    expect(calls).toHaveBeenCalledTimes(3);
  });

  it('checks direct and nested children across distinct nodes without trusting index pointers alone', async () => {
    const { getDiscussion } = await import('./hiveApi');
    const get = rpc((method, params, node) => {
      if (method === 'bridge.get_discussion') return {
        'writer/article': { ...root, children: 2 },
        '#not-a-key': { ...one, children: 1 },
      };
      if (params[0] === 'reader-one') return node === alternate ? [nested] : [];
      return [one];
    });
    const discussion = await getDiscussion('writer', 'article', true, { expectedChildren: 2 });
    expect(discussion['writer/article'].replies).toEqual(['reader-one/first']);
    expect(discussion['reader-one/first'].replies).toEqual(['reader-two/nested']);
    expect(discussion['reader-two/nested'].parent_permlink).toBe('first');
    expect(get.mock.calls.some(([node]) => node === alternate)).toBe(true);
    expect(get.mock.calls.length).toBeLessThanOrEqual(8);
  });

  it('looks for the published permlink even when the old indexed count matches', async () => {
    const { getDiscussion } = await import('./hiveApi');
    const calls = rpc((method, params) => {
      if (method === 'bridge.get_discussion') return { ...rootOnly, 'reader-one/first': one };
      if (method === 'condenser_api.get_content' && params.join('/') === 'reader-two/second') return two;
      return [];
    });
    const result = await getDiscussion('writer', 'article', true, { expectedChildren: 1, expectedReply: two });
    expect(result['writer/article'].replies).toEqual(['reader-one/first', 'reader-two/second']);
    expect(calls).toHaveBeenCalledTimes(2);
  });

  it('gives the view partial verified replies without overwriting a complete cached thread', async () => {
    const { getDiscussion, IncompleteDiscussionError, apiCache } = await import('./hiveApi');
    const good = { ...rootOnly, 'reader-one/first': one, 'reader-two/second': two };
    rpc(() => good);
    await getDiscussion('writer', 'article');
    const calls = rpc((method) => method === 'bridge.get_discussion'
      ? { ...rootOnly, 'reader-one/first': one }
      : [one, { ...two, parent_author: 'unrelated' }]);
    const retry = getDiscussion('writer', 'article', true, { expectedChildren: 2 });
    await expect(retry).rejects.toBeInstanceOf(IncompleteDiscussionError);
    await expect(retry).rejects.toMatchObject({ partial: { 'reader-one/first': expect.anything() } });
    await expect(retry).rejects.not.toHaveProperty('partial.reader-two/second');
    await expect(getDiscussion('writer', 'article')).resolves.toHaveProperty('reader-two/second');
    expect(apiCache.has('discussion:writer:article:v2')).toBe(true);
    expect(calls.mock.calls.length).toBeLessThanOrEqual(8);
  });

  it('does not reuse a read that started before the exact thread was invalidated', async () => {
    const { getDiscussion, invalidateDiscussionCache, apiCache } = await import('./hiveApi');
    let finishOld!: (value: unknown) => void;
    const stalled = new Promise(resolve => { finishOld = resolve; });
    const fetchMock = rpc(() => stalled);
    apiCache.set('post:writer:article:', root);
    apiCache.set('post:writer:article-other:', root);
    const first = getDiscussion('writer', 'article');
    expect(fetchMock.mock.calls[0]?.[0]).toBe(primary);
    invalidateDiscussionCache('writer', 'article');
    expect(apiCache.has('post:writer:article:')).toBe(false);
    expect(apiCache.has('post:writer:article-other:')).toBe(true);
    rpc(() => ({ ...rootOnly, 'reader-one/first': one }));
    const afterPost = await getDiscussion('writer', 'article', true, { expectedReply: one });
    finishOld(rootOnly);
    await first;
    expect(afterPost).toHaveProperty('reader-one/first');
    await expect(getDiscussion('writer', 'article')).resolves.toEqual(afterPost);
  });
});

describe('RPC URL protocol validation', () => {
  it('rejects HTTP before a connectivity test or save in HTTPS pages', async () => {
    const { addCustomHiveNode, getHiveNodeUrlError, pingNode } = await import('./hiveApi');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(getHiveNodeUrlError('http://rpc.example')).toMatch(/HTTPS/);
    expect(addCustomHiveNode('http://rpc.example')).toMatchObject({ success: false, error: expect.stringMatching(/HTTPS/) });
    expect(await pingNode('http://rpc.example')).toBe(-1);
    expect(localStorage.getItem('nebulosa_custom_rpc_nodes')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('excludes previously saved HTTP nodes and falls back from a saved HTTP selection', async () => {
    localStorage.setItem('nebulosa_custom_rpc_nodes', JSON.stringify(['http://old.example', 'https://custom.example']));
    localStorage.setItem('nebulosa_active_rpc_node', 'http://old.example');
    const { getCustomHiveNodes, getActiveNode, DEFAULT_HIVE_NODES } = await import('./hiveApi');
    expect(getCustomHiveNodes()).toEqual(['https://custom.example']);
    expect(getActiveNode()).toBe(DEFAULT_HIVE_NODES[0]);
  });

  it('keeps HTTP usable for a locally served HTTP app and rejects unsupported protocols', async () => {
    vi.stubGlobal('window', { location: { protocol: 'http:' }, dispatchEvent: vi.fn(), addEventListener: vi.fn() });
    const { getHiveNodeUrlError, addCustomHiveNode, getActiveNode } = await import('./hiveApi');
    expect(addCustomHiveNode('http://localhost:8090')).toEqual({ success: true });
    expect(getActiveNode()).toBe('http://localhost:8090');
    expect(getHiveNodeUrlError('javascript:alert(1)')).toBeTruthy();
    expect(getHiveNodeUrlError('not a url')).toBeTruthy();
  });
});

describe('page data caching', () => {
  it('invalidates changed account data only after Keychain confirms a successful operation', async () => {
    const { apiCache } = await import('./hiveApi');
    const { setProfileCache, getProfileCache } = await import('./profileCache');
    const { KeychainService } = await import('./keychain');
    let success = false;
    window.hive_keychain = {
      requestCustomJson: (...args: any[]) => args.at(-1)({ success }),
      requestBroadcast: (...args: any[]) => args.at(-1)({ success })
    };
    apiCache.set('following_details:alice:1000', ['bob']);
    apiCache.set('following_details:carol:1000', ['bob']);
    await KeychainService.followUser('alice', 'bob', false);
    expect(apiCache.has('following_details:alice:1000')).toBe(true);
    success = true;
    await KeychainService.followUser('alice', 'bob', false);
    expect(apiCache.has('following_details:alice:1000')).toBe(false);
    expect(apiCache.has('following_details:carol:1000')).toBe(true);
    apiCache.set('subscriptions:alice', [['hive-123']]);
    await KeychainService.subscribeCommunity('alice', 'hive-123', false);
    expect(apiCache.has('subscriptions:alice')).toBe(false);
    setProfileCache('alice', { profile: { name: 'Old' } });
    apiCache.set('profile:alice', { name: 'Old' });
    apiCache.set('account:alice', { name: 'alice' });
    await KeychainService.updateProfile('alice', { name: 'New' });
    expect(apiCache.has('profile:alice')).toBe(false);
    expect(apiCache.has('account:alice')).toBe(false);
    expect(getProfileCache('alice')).toBeNull();
  });

  it('shares notification data between badge and inbox, expires it and honors manual refresh', async () => {
    const { getAccountNotifications } = await import('./hiveApi');
    const rows = Array.from({ length: 50 }, (_, id) => ({ id: String(id), msg: 'Activity' }));
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ result: rows }) });
    vi.stubGlobal('fetch', fetchMock);
    const [badge, inbox] = await Promise.all([getAccountNotifications('alice', 15), getAccountNotifications('alice', 50)]);
    expect(badge).toHaveLength(15); expect(inbox).toHaveLength(50);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await getAccountNotifications('alice', 50);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await getAccountNotifications('alice', 50, undefined, true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30_000);
    await getAccountNotifications('alice', 15);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await getAccountNotifications('bob', 15);
    await getAccountNotifications('alice', 50, 'cursor');
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('caches complete following lists, shares simultaneous loads and invalidates derived feeds after changes', async () => {
    const { getAllFollowingWithDetails, invalidateFollowingCache, apiCache } = await import('./hiveApi');
    const fetchMock = vi.fn(async (_url, init) => {
      const { method } = JSON.parse(init.body);
      const result = method === 'condenser_api.get_following'
        ? [{ following: 'bob' }, { following: 'carol' }]
        : [{ name: 'bob', last_post: '2026-11-09T10:00:00' }, { name: 'carol' }];
      return { ok: true, json: async () => ({ result }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    const [first, same] = await Promise.all([getAllFollowingWithDetails('alice'), getAllFollowingWithDetails('alice')]);
    expect(first).toEqual(same); expect(first.map(row => row.username)).toEqual(['bob', 'carol']);
    await getAllFollowingWithDetails('alice');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await getAllFollowingWithDetails('alice', 1000, true);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    apiCache.set('followed_root_feed:alice:20::', ['old']);
    apiCache.set('followed_root_feed:alice.other:20::', ['other']);
    invalidateFollowingCache('alice');
    expect(apiCache.has('followed_root_feed:alice:20::')).toBe(false);
    expect(apiCache.has('followed_root_feed:alice.other:20::')).toBe(true);
    await getAllFollowingWithDetails('alice');
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('keeps following profile targets and display names safe for rendering', async () => {
    const { getAllFollowingWithDetails, apiCache } = await import('./hiveApi');
    const fetchMock = vi.fn(async (_url, init) => {
      const { method, params } = JSON.parse(init.body);
      if (method !== 'condenser_api.get_following') expect(params).toEqual([['bob', 'constructor']]);
      const result = method === 'condenser_api.get_following'
        ? [{ following: 'bob' }, { following: 'constructor' }, { following: 'invalid/name' }]
        : [{ name: 'bob', posting_json_metadata: JSON.stringify({ profile: { name: { text: 'Bob' } } }) }];
      return { ok: true, json: async () => ({ result }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    const creators = await getAllFollowingWithDetails('alice');
    expect(creators.map(creator => creator.username)).toEqual(['bob', 'constructor']);
    expect(creators[0].name).toBeUndefined();

    apiCache.set('following_details:alice:1000', [
      { username: 'bob', name: '<strong>Bob</strong>' },
      { username: 'invalid/name' }
    ]);
    await expect(getAllFollowingWithDetails('alice')).resolves.toEqual([
      { username: 'bob', name: '<strong>Bob</strong>' }
    ]);
  });

  it('keeps valid account posts on an RPC failure rather than caching a fake empty feed', async () => {
    const { getAccountPosts, apiCache, CACHE_TTL } = await import('./hiveApi');
    const posts = [{ author: 'alice', permlink: 'post', body: 'Full article' }];
    apiCache.set('account_posts:blog:alice:20', posts, CACHE_TTL.FEED);
    await vi.advanceTimersByTimeAsync(CACHE_TTL.FEED);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ error: { message: 'not found' } }) }));
    await expect(getAccountPosts('blog', 'alice')).resolves.toEqual(posts);
    expect(apiCache.has('account_posts:blog:alice:20')).toBe(false);
  });

  it('caches legitimate empty ranked feeds but always reads Created live', async () => {
    const { getRankedPosts } = await import('./hiveApi');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ result: [] }) });
    vi.stubGlobal('fetch', fetchMock);
    await getRankedPosts('hot'); await getRankedPosts('hot');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await getRankedPosts('created'); await getRankedPosts('created');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
