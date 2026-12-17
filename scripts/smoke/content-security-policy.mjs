/* npm run build
 * npm install --prefix /tmp/vision-csp-browser @sparticuz/chromium playwright-core
 * cp scripts/smoke/content-security-policy.mjs /tmp/vision-csp-browser/
 * node /tmp/vision-csp-browser/content-security-policy.mjs dist
 * All external responses are fixtures. No keys or chain operations.
 */
import assert from 'node:assert/strict';
import {existsSync, statSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';
import bin from '@sparticuz/chromium';

const dist = resolve(process.argv[2] || 'dist');
const index = readFileSync(resolve(dist, 'index.html'), 'utf8');
assert.equal(readFileSync(resolve(dist, '404.html'), 'utf8'), index);
assert.match(index, /script-src &#39;self&#39;; script-src-attr &#39;none&#39;/);
const origin = 'https://neb.test';
const other = 'https://unapproved.test';
const author = 'fixture-author', permlink = 'policy-check';
const post = {
  author, permlink, title: 'Browser policy fixture', body: [
    'A benign story to exercise browser security policy. '.repeat(8),
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.bitchute.com/video/ZyXwV6543210/',
  ].join('\n\n'), created: '2026-12-10T00:00:00', category: 'hive',
  json_metadata: {}, active_votes: [], children: 0, depth: 0, parent_author: '',
  payout: 0, pending_payout_value: '0.000 HBD',
};
const browser = await chromium.launch({executablePath: await bin.executablePath(), args: bin.args });
try {
  const context = await browser.newContext({viewport:{width:1280,height:900},locale:'en-US'});
  // Model the official isolated extension content script, not an existing
  // window.hive_keychain object. Every response is local and unsigned.
  await context.addInitScript(() => {
    window.policyEvents = [];
    window.walletRequests = [];
    document.addEventListener('securitypolicyviolation', e => window.policyEvents.push({
      directive:e.effectiveDirective, blocked:e.blockedURI,
    }));
    document.addEventListener('swHandshake_hive', () => window.postMessage(
      {type:'hive_keychain_handshake'}, location.origin,
    ));
    document.addEventListener('swRequest_hive', ({detail}) => {
      window.walletRequests.push(detail.type);
      window.postMessage({type:'hive_keychain_response',
        response:{request_id:detail.request_id,success:detail.type==='signBuffer'}},location.origin);
    });
  });
  const cors = {'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'};
  const requests = [], errors = [];
  function rpc({ id, method, params }) {
    let result = [];
    if (method === 'bridge.get_post' || method === 'condenser_api.get_content') result = post;
    if (method === 'bridge.get_discussion') result = {[`${author}/${permlink}`]:post};
    if (method === 'condenser_api.get_accounts') result = (params?.[0] || []).map(name => ({
      name, vesting_shares:'1.000000 VESTS',delegated_vesting_shares:'0.000000 VESTS',
      received_vesting_shares:'0.000000 VESTS',voting_manabar:{current_mana:700000,last_update_time:Math.floor(Date.now()/1000)},
    }));
    return {jsonrpc:'2.0',id:id??1,result};
  }
  await context.route(/.*/, async route => {
    const req = route.request(), url = new URL(req.url());
    requests.push(req.url());
    if (url.origin === origin) {
      const file = resolve(dist, '.'+url.pathname);
      return route.fulfill({path:file.startsWith(dist+'/')&&existsSync(file)&&statSync(file).isFile()?file:dist+'/index.html'});
    }
    if (req.method() === 'OPTIONS') return route.fulfill({status:204,headers:cors});
    if (url.origin === 'https://www.youtube-nocookie.com' || url.origin === 'https://www.bitchute.com')
      return route.fulfill({contentType:'text/html',body:'<p>Approved video fixture</p>'});
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.endsWith('/ort.wasm.min.mjs')) {
      return route.fulfill({headers:cors,contentType:'text/javascript',body:`
        export const env={wasm:{}};
        export class Tensor { constructor(_type,data){this.data=data} dispose(){} }
        export const InferenceSession={async create() {
          await WebAssembly.compile(Uint8Array.of(0,97,115,109,1,0,0,0));
          return {async run(){return {waveform:new Tensor('float32',new Float32Array(48000))}}}
        }};
      `});
    }
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.endsWith('/dist/browser.js')) {
      return route.fulfill({headers:cors,contentType:'text/javascript',body:`
        export async function createEspeak(){return {async loadVoice(){},phonemes(){return 'a'}}}
      `});
    }
    if (url.hostname === 'huggingface.co') return url.pathname.endsWith('config.json')
      ? route.fulfill({headers:cors,json:{voices:['em_alex'],vocab:{a:1,'.':2}}})
      : route.fulfill({headers:cors,contentType:'application/octet-stream',body:'fixture'});
    if (req.resourceType() === 'image') return route.fulfill({headers:cors,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'});
    let q; try { q = req.postDataJSON(); } catch {}
    return route.fulfill({headers:cors,json:q?Array.isArray(q)?q.map(rpc):rpc(q):[]});
  });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin+'/post/@'+author+'/'+permlink);
  await page.locator('#sanitized-post-body').waitFor();
  await page.evaluate(host => {
    const foreign = document.createElement('script');
    foreign.src = host+'/benign-policy-check.js';
    const inline = document.createElement('script');
    inline.textContent = '/* CSP smoke check: no work performed */';
    const button = document.createElement('button');
    button.setAttribute('onclick','/* CSP attribute smoke check */');
    const frame = document.createElement('iframe');
    frame.src = host+'/frame';
    document.body.append(foreign, inline, button, frame);
    button.click();
  },other);
  await page.waitForFunction(() => ['script-src-elem','script-src-attr','frame-src'].every(
    directive => window.policyEvents.some(e => e.directive===directive)));
  const denials = await page.evaluate(() => window.policyEvents);
  assert.ok(denials.some(x=>x.directive==='script-src-elem'&&x.blocked==='inline'));
  assert.ok(denials.some(x=>x.directive==='script-src-elem'&&x.blocked.startsWith(other)));
  assert.ok(!requests.some(url=>url.startsWith(other)));
  console.log('Blocked inline/external scripts, inline handlers and unapproved frames');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('nebulosa:open-login')));
  await page.locator('#login-hive-username').fill('fixture-user');
  await page.getByRole('button',{name:/connect.*keychain|sign in.*keychain|login.*keychain|log in.*keychain/i}).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('hive_keychain_user') || 'null')?.username==='fixture-user');
  assert.deepEqual(await page.evaluate(()=>window.walletRequests),['signBuffer']);
  console.log('Keychain fallback handshake and simulated login worked');

  for(const [name, host] of [['YouTube','https://www.youtube-nocookie.com'],['BitChute','https://www.bitchute.com']]){
    const video = page.locator('.nebulosa-lazy-video-facade').filter({hasText:new RegExp(name,'i')}).first();
    await video.click();
    await page.waitForFunction(url=>[...document.querySelectorAll('iframe')].some(el=>el.src.startsWith(url)),host);
    assert.ok(requests.some(url=>url.startsWith(host)));
  }
  console.log('YouTube and BitChute click-to-load frames worked');

  await page.getByRole('combobox',{name:'Reading voice'}).selectOption('em_alex');
  await page.getByRole('button',{name:'Listen',exact:true}).click();
  await page.getByRole('button',{name:'Pause',exact:true}).waitFor({timeout:12000});
  assert.ok(requests.some(url=>/tinyVoca\.worker-[^/]+\.js/.test(url)));
  assert.ok(requests.some(url=>url.includes('/ort.wasm.min.mjs')));
  assert.deepEqual(errors,[]);
  const final = await page.evaluate(()=>window.policyEvents);
  assert.ok(!final.some(e=>e.directive==='worker-src'||(e.blocked!=='inline'&&(e.blocked.startsWith('https://cdn.jsdelivr.net')||e.blocked.includes('youtube-nocookie')||e.blocked.includes('bitchute')))));
  console.log('Reading worker imported its pinned fixture module and compiled WebAssembly');
  await context.close();
} finally { await browser.close(); }
