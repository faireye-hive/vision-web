/* From the repository root:
 *   npm run build
 *   npm install --prefix /tmp/vision-reader-smoke --no-audit --no-fund @sparticuz/chromium playwright-core
 *   cp scripts/smoke/profile-reader-scroll.mjs /tmp/vision-reader-smoke/
 *   node /tmp/vision-reader-smoke/profile-reader-scroll.mjs dist
 *
 * All requests are routed to the production build or deterministic fixtures.
 */
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import packagedChromium from '@sparticuz/chromium';
const origin = 'http://vision.test';
const dist = resolve(process.argv[2] || 'dist');
const browser = await chromium.launch({
  executablePath: await packagedChromium.executablePath(), args: packagedChromium.args.filter(a => a !== '--hide-scrollbars'), headless: true,
});
const body = Array.from({length: 18}, (_, i) =>
  `## Chapter ${i + 1}\n\nThis is a paragraph to exercise scrolling in the production reader. `.repeat(3),
).join('\n\n');
const posts = Array.from({length: 7}, (_, i) => ({
  author: 'scroll-test', title: `Reader fixture ${i + 1}`, permlink: 'post-'+(i+1), body,
  created:'2026-12-17T10:10:10', category:'hive', json_metadata:{tags:['hive','art']}, active_votes:[],
  pending_payout_value:'0.000 HBD', payout:0, children:0, stats:{total_votes:0}, parent_author:'', depth:0,
}));
const profile = { name: 'scroll-test', posting_json_metadata:'{"profile":{"name":"Scroll Test"}}', json_metadata:'{}', reputation:'0', created:'2024-07-07T11:11:11', post_count:7, vesting_shares:'0.000000 VESTS', balance:'0.000 HIVE', hbd_balance:'0.000 HBD', voting_manabar:{current_mana:0,last_update_time:0} };
const rpc = ({id, method, params}) => {
  const permlink = params?.permlink ?? params?.[1];
  const post = posts.find(item => item.permlink === permlink) || posts[0];
  const result = {
    'condenser_api.get_accounts': [profile],
    'bridge.get_profile':{name:profile.name, metadata:{profile:{name:'Scroll Test'}}, stats:{followers:0,following:0}},
    'bridge.get_account_posts':posts,
    'bridge.get_post':post,
    'condenser_api.get_content':post,
    'bridge.get_discussion':{[`${post.author}/${post.permlink}`]:post},
    'condenser_api.get_dynamic_global_properties':{head_block_number:100,total_vesting_fund_hive:'1000.000 HIVE',total_vesting_shares:'1000.000000 VESTS'},
    'condenser_api.get_trending_tags':[{name:'hive',comments:10,total_payouts:'0.000 HBD'}],
  }[method] ?? [];
  return { jsonrpc:'2.0', id:id??1, result };
};
async function context(width){
  const c = await browser.newContext({ viewport:{width,height:780} });
  await c.route(/.*/, async (route) => {
    const req=route.request();
    if(req.url().startsWith(origin+'/')){
      const filename=resolve(dist,'.'+new URL(req.url()).pathname);
      const file=filename.startsWith(dist+'/') && existsSync(filename)&&statSync(filename).isFile()?filename:dist+'/index.html';
      return route.fulfill({path:file});
    }
    if(req.resourceType()==='image')return route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"></svg>'});
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}});
    let request;
    try { request = req.postDataJSON(); } catch {}
    return route.fulfill({json:request ? Array.isArray(request)? request.map(rpc):rpc(request) : [],cors:true});
  });
  return c;
}
const readMetrics = p => p.evaluate(() => {
 const reader = document.querySelector('#profile-post-reader') || document.querySelector('#in-place-post-reader')?.parentElement?.parentElement;
 const root = document.documentElement;
 return {x: scrollX, y:scrollY, width:innerWidth, rootWidth:root.scrollWidth, rootH:root.scrollHeight, rootOverflow:getComputedStyle(root).overflowY, readerOverflow:reader&&getComputedStyle(reader).overflowY, readerY:reader?.scrollTop, readerH:reader?.scrollHeight, readerClientH:reader?.clientHeight};
});
const reader = '#profile-post-reader';
const url = '/profile/@scroll-test';
try {
 for(const width of [320, 390, 1366]){
  const c = await context(width);
  if (width === 390) await c.route('**/assets/PostReader-*.js', async route => {
    await new Promise(resolveDelay => setTimeout(resolveDelay, 1600));
    await route.fallback();
  });
  const page = await c.newPage();
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+url);
  const opener = page.getByRole('button', { name: 'Read Reader fixture 3', exact: true }).first();
  await opener.waitFor({state:'visible'});
  await opener.evaluate(el=>el.scrollIntoView({block:'center'}));
  await page.waitForTimeout(100);
  const before = await readMetrics(page);
  if (width === 390) {
    await opener.click();
    const fallback = page.getByRole('button', {name:'Back to profile', exact:true});
    await fallback.waitFor();
    assert.equal(await page.locator('#in-place-post-reader').count(),0);
    await page.keyboard.press('Escape');
    await page.waitForURL('**'+url);
    await page.waitForSelector(reader,{state:'detached'});
    await page.waitForFunction(y=>scrollY===y,before.y);
  }
  await opener.click();
  await page.waitForSelector('#in-place-post-reader');
  const opened = await readMetrics(page);
  assert.ok(before.y>100 && before.rootH>780);
  assert.equal(opened.rootOverflow,'hidden');
  assert.equal(opened.y,before.y);
  assert.ok(opened.readerH>opened.readerClientH && opened.readerOverflow==='auto');
  assert.equal(opened.readerY,0);
  assert.ok(opened.rootWidth<=width+1);
  await page.locator(reader).focus();
  await page.keyboard.press('PageDown');
  await page.waitForFunction(()=>document.querySelector('#profile-post-reader').scrollTop>240);
  await page.waitForSelector('[title="Scroll to Top"]');
  await page.waitForFunction(()=>{
    const button = document.querySelector('[title="Scroll to Top"]');
    return Number.parseInt(button.innerText.match(/(\d+)%/)?.[1] ?? '0', 10) > 0;
  });
  await page.locator(reader).evaluate(el=>el.scrollTop=el.scrollHeight);
  await page.mouse.move(width/2,300);
  await page.mouse.wheel(0,500);
  assert.equal((await readMetrics(page)).y,before.y);
  await page.locator('[title="Scroll to Top"]').click();
  await page.waitForFunction(()=>document.querySelector('#profile-post-reader').scrollTop===0);
  await page.locator('#floating-comments-shortcut-btn').click();
  await page.waitForFunction(()=>{
    const container=document.querySelector('#profile-post-reader').getBoundingClientRect();
    const top=document.querySelector('#comments-section').getBoundingClientRect().top;
    return top>=container.top && top<container.bottom;
  });
  assert.ok((await readMetrics(page)).readerY>300);
  await page.keyboard.press('Escape');
  await page.waitForURL('**'+url);
  await page.waitForSelector(reader,{state:'detached'});
  await page.waitForFunction(y=>scrollY===y,before.y);
  assert.equal((await readMetrics(page)).rootOverflow,before.rootOverflow);
  assert.ok(await opener.evaluate(el=>el===document.activeElement));
  await opener.click(); await page.waitForSelector('#in-place-post-reader');
  await page.goBack(); await page.waitForSelector(reader,{state:'detached'});
  await page.waitForFunction(y=>scrollY===y,before.y);
  await page.goForward(); await page.waitForSelector(reader);
  assert.equal((await readMetrics(page)).readerY,0);
  await page.reload(); await page.waitForSelector('#in-place-post-reader');
  await page.getByRole('button',{name:'Close post',exact:true}).click();
  await page.waitForURL('**'+url);
  await opener.click(); await page.waitForSelector('#in-place-post-reader');
  await page.locator('[title="View #art"]').click();
  await page.waitForURL('**/tag/art');
  await page.waitForSelector(reader,{state:'detached'});
  await page.goBack(); await page.waitForURL('**'+url);
  await opener.click(); await page.waitForSelector('#in-place-post-reader');
  await page.locator(reader).getByText('Reader fixture 1', { exact: true }).click();
  await page.waitForURL('**/post/@scroll-test/post-1');
  await page.waitForFunction(()=>document.querySelector('#profile-post-reader').scrollTop===0);
  await page.goBack(); await page.waitForURL('**'+url); await page.waitForSelector(reader,{state:'detached'});
  await page.goto(origin+'/post/@scroll-test/post-1');
  await page.waitForSelector('#in-place-post-reader');
  assert.equal(await page.locator(reader).count(),0);
  assert.notEqual((await readMetrics(page)).rootOverflow,'hidden');
  await page.locator('#floating-comments-shortcut-btn').click();
  await page.waitForFunction(()=>scrollY>300);
  assert.deepEqual(errors,[]);
  console.log('PASS',width,': one scroll area, document stays put, PageDown, Top, Comments, Escape, browser Back/Forward, reload, tag, related post and direct reader');
  await c.close();
 }
} finally{ await browser.close(); }
