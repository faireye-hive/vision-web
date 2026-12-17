/* Build with npm run build and run through a fixture browser:
 * npm install --prefix /tmp/vision-mm-browser @sparticuz/chromium playwright-core
 * node scripts/smoke/follow-suggestions.mjs dist
 * Set BROWSER_FIXTURE_ROOT to reuse a different external install directory.
 */
import assert from 'node:assert/strict';
import {existsSync,statSync} from 'node:fs';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
const require = createRequire(resolve(process.env.BROWSER_FIXTURE_ROOT || '/tmp/vision-mm-browser', 'package.json'));
const {chromium} = require('playwright-core');
const {default: bin} = await import(require.resolve('@sparticuz/chromium'));
const dist = resolve(process.argv[2]);
const origin = 'http://vision.test';
const browser = await chromium.launch({ executablePath: await bin.executablePath(), args: bin.args, headless:true });
const names = Array.from({length:24}, (_,i)=>'hive-writer'+String(i+1).padStart(2,'0'));
const authors = ['test-reader','test-followed','test-muted',...names];
const makePost = (author, i) => ({post_id:i+1,author,permlink:'public-note-'+i, title:'Public story '+i, body:'A public story about Hive.', category:'hive-'+(110001+i%4), community:'hive-'+(110001+i%4), community_title:'Community '+(i%4), created:new Date().toISOString(), children:0, depth:0, active_votes:[], payout:0, author_reputation:45});
const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
async function open(width) {
  const context = await browser.newContext({ viewport:{ width, height:950 } });
  const activity = { ranked:[], followReads:[], calls:[], errors:[] };
  await context.addInitScript(()=>{
    try { localStorage.setItem('hive_keychain_user', JSON.stringify({ username:'test-reader', avatar:'', hasKeychain:true })); } catch {}
    window.__acceptFollow = false;
    window.__mockFollows = [];
    window.hive_keychain = { requestHandshake: callback=>callback(), requestCustomJson: (_user,id,_key,payload,_caption,callback)=>{
      window.__mockFollows.push({id,payload});
      callback({ success:window.__acceptFollow, message:window.__acceptFollow?'Confirmed by mock':'Declined by mock' });
    } };
  });
  await context.route(/.*/,async route=>{
    const req=route.request();
    if(req.url().startsWith(origin+'/')){
      const filename=resolve(dist,'.'+new URL(req.url()).pathname);
      const file=filename.startsWith(dist+'/')&&existsSync(filename)&&statSync(filename).isFile()?filename:dist+'/index.html';
      return route.fulfill({path:file});
    }
    if(req.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    if(req.resourceType()==='image') return route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'});
    let reqBody;
    try { reqBody=req.postDataJSON(); } catch {}
    const rpc = ({method,params,id})=>{
      activity.calls.push(method);
      let result=[];
      if(method==='bridge.get_ranked_posts'){
        activity.ranked.push(params.sort);
        const offset = params.sort==='created'?12:0;
        result=authors.slice(offset,offset+18).map((author,i)=>makePost(author,i+offset));
      }
      if (method==='condenser_api.get_following') {
        activity.followReads.push(params[3]);result=[{ following:'test-followed' }];
      }
      if (method==='bridge.get_follow_list') result=[{ name:'test-muted' }];
      if (method==='condenser_api.get_dynamic_global_properties') result={head_block_number:1};
      return { jsonrpc:'2.0', id:id??1, result };
    };
    return route.fulfill({headers:cors,json:reqBody?.method ? rpc(reqBody) : Array.isArray(reqBody) ? reqBody.map(rpc) : []});
  });
  const page=await context.newPage();
  page.on('pageerror', e=>activity.errors.push(e.message));
  await page.goto(origin+'/feed',{waitUntil:'domcontentloaded'});
  return {page,context,activity};
}
try {
  const { page, context, activity } = await open(1440);
  const sidebar=page.locator('#recommended-users-card');
  try {
    await sidebar.locator('li').first().waitFor({timeout:8000});
    const read=()=>sidebar.locator('li button:first-child').allTextContents().then(rows=>rows.map(text=>text.match(/@([a-z0-9.-]+)/)?.[1]));
    const first=await read();
    const noExclusions=rows=>assert.ok(rows.every(name=>name && names.includes(name)),JSON.stringify(rows));
    assert.equal(first.length,6);
    noExclusions(first);
    const baseline=activity.ranked.filter(sort=>sort==='hot'||sort==='created').length;
    assert.equal(baseline,2);
    await sidebar.getByRole('button',{name:'Show more creators'}).click();
    const second=await read();
    assert.equal(second.length,6);
    assert.ok(second.every(name=>!first.includes(name)), JSON.stringify({first,second}));
    noExclusions(second);
    await page.waitForTimeout(400);
    assert.deepEqual(await read(),second);
    assert.equal(activity.ranked.filter(sort=>sort==='hot'||sort==='created').length,baseline);
    const selected=second[0];
    const follow=sidebar.getByRole('button',{name:'Follow @'+selected});
    await follow.click();
    await sidebar.getByRole('alert').waitFor();
    assert.deepEqual(await read(),second);
    await page.evaluate(()=>{window.__acceptFollow=true});
    await follow.click();
    await follow.waitFor({state:'detached'});
    const after=await read();
    assert.equal(after.length,6);
    assert.ok(!after.includes(selected));
    assert.deepEqual(after.slice(0,5),second.slice(1));
    assert.equal(await page.evaluate(()=>window.__mockFollows.length),2);
    assert.deepEqual(activity.errors,[]);
    console.log('1440px: six different creators after rotating, no repeated ranked calls or excluded accounts; mock follow failure preserved rows, mock success replaced only its author.');
  } catch (error) {
    console.log('Diagnostic',activity,(await page.locator('body').innerText()).slice(0,1300)); throw error;
  }
  await context.close();
  const mobile=await open(390);
  await mobile.page.locator('main').waitFor();
  await mobile.page.waitForTimeout(500);
  assert.ok(!await mobile.page.locator('#recommended-users-card').isVisible());
  assert.ok(!mobile.activity.ranked.includes('created'));
  assert.ok(!mobile.activity.followReads.includes(1000));
  assert.deepEqual(mobile.activity.errors,[]);
  await mobile.context.close();
  console.log('390px: hidden rail did not make recommendation RPCs.');
} finally { await browser.close(); }
