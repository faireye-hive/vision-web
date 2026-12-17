// npm install --prefix /tmp/shorts-follow-qa-browser --no-audit --no-fund @sparticuz/chromium playwright-core
// npm run build && node scripts/smoke/shorts-performance.mjs dist
// BASELINE=1 records legacy behavior instead of asserting fixes. CPU_RATE=4 by default.
import assert from 'node:assert/strict';
import {existsSync,statSync} from 'node:fs';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';

const require=createRequire(resolve(process.env.BROWSER_FIXTURE_ROOT||'/tmp/shorts-follow-qa-browser','package.json'));
const {chromium}=require('playwright-core');
const {default: chrome}=await import(require.resolve('@sparticuz/chromium'));
const dist=resolve(process.argv[2]),origin='https://shorts-perf-fixture.invalid';
const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
const multiplier=Number(process.env.CPU_RATE||4);
const numPosts=Number(process.env.SHORTS_LOAD||480);
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
const cs='snap-container-baseline';
const clock=i=>new Date(Date.now()-i*1000).toISOString().replace(/\.\d+Z$/,'');
const letters=i=>String.fromCharCode(97+Math.floor(i/26)%26,97+i%26);
const posts=Array.from({length:numPosts},(_,i)=>{
  const name=i===0?'Artwork exact fixture':i===1?'Artist prefix fixture':'Common field journal fixture';
  const tags=['orchid'+letters(i),'canopy'+letters(i),'meadow'+letters(i)];
  if(i===0)tags.push('art');
  if(i===1)tags.push('artist');
  if(i===numPosts-1)tags.push('beyondinitialpage');
  return {author:'reader-fixture',permlink:'story-'+i,parent_author:'peak.snaps',parent_permlink:cs,category:'hive-124838',descendants:0,
    created:clock(i),title:'',body:[name,'common passage fixture unique-row-'+String(i).padStart(4,'0'),
      ('Gentle background prose about trees, photography, and open trails. ').repeat(9),
      tags.join(' #')].join('\n\n').replace('orchid'+letters(i),'#orchid'+letters(i)),
    children:i%5,depth:1,active_votes:[],net_rshares:0,payout:0,replies:[],json_metadata:JSON.stringify({tags,format:'markdown'}),post_id:i+1};
});
const rankedNames=[];
const pageErrors=[];
const count={catalog:0,containers:0,other:0,writes:0};
const choices={prefixFalsePositive:null};
const stats={posts:numPosts,rawTags:new Set(posts.flatMap(p=>JSON.parse(p.json_metadata).tags)).size,cpuRate:multiplier};
const ctx=await browser.newContext({viewport:{width:393,height:840}});
await ctx.route(/.*/,async route=>{
  const req=route.request();
  if(req.url().startsWith(origin+'/')){
    const filename=resolve(dist,'.'+new URL(req.url()).pathname);
    const file=filename.startsWith(dist+'/')&&existsSync(filename)&&statSync(filename).isFile()?filename:dist+'/index.html';
    return route.fulfill({path:file});
  }
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  if(req.resourceType()==='image')return route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'});
  let data;try{data=req.postDataJSON()}catch{}
  const rpc=({method,params,id})=>{
    let result=[];
    if(method==='bridge.get_account_posts'&&params?.account==='peak.snaps'){count.catalog++;result=[{author:'peak.snaps',permlink:cs,created:clock(0),children:numPosts,title:'Fixture catalog'}];}
    else if(method==='condenser_api.get_content_replies'&&params?.[0]==='peak.snaps'){count.containers++;result=posts;}
    else{count.other++;if(/broadcast/i.test(method))count.writes++;if(method==='bridge.get_ranked_posts')rankedNames.push(params?.sort);}
    return {jsonrpc:'2.0',id:id??1,result};
  };
  return route.fulfill({headers,json:Array.isArray(data)?data.map(rpc):data?.method?rpc(data):[]});
});
await ctx.addInitScript(()=>{
  try{localStorage.setItem('nebulosa_ui_locale','en');}catch{}
  window.fixtureEntries=[];
  for(const kind of ['event','longtask']){
    try{
      new PerformanceObserver(list=>{for(const item of list.getEntries()){
        window.fixtureEntries.push({type:kind,name:item.name,duration:item.duration,start:item.startTime});
      }}).observe({type:kind,buffered:true,durationThreshold:16});
    }catch{}
  }
});
const page=await ctx.newPage();
page.setDefaultTimeout(14000);
page.on('pageerror',e=>pageErrors.push(e.message));
await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate',{rate:multiplier});
const tagBtn=page.locator('#shorts-mobile-floating-tags');
const filterBtn=page.locator('#shorts-nav-filter-btn');
const tagsTitle=page.getByRole('heading',{name:'Shorts Tags',exact:true});
const filter=page.getByRole('dialog',{name:'Shorts Filter',exact:true});
const feed=page.locator('.shorts-page').first();
const search=page.locator('#shorts-search-input');
const tagTiles=page.locator('button[title="Pin tag to favorites"], button[title="Unpin tag"]');
const filterTiles=filter.locator('button[title^="Filter feed by #"]');
const shorten=obj=>JSON.stringify(obj);
const raf=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function measured(name,job){
  const start=await page.evaluate(()=>performance.now());
  await job();
  await raf();
  stats[name]=Math.round(await page.evaluate(s=>performance.now()-s,start));
}
const title=(text)=>feed.getByText(text,{exact:true}).first();
const tagSearch=()=>page.getByPlaceholder(/Search tags?/i).first();
const filterSearch=()=>filter.getByRole('searchbox').or(filter.getByPlaceholder(/search (tags|hashtags)/i)).first();
const num=(x)=>Number(x||0);
async function chooseTagFromModal(tag){
  const label=page.getByText('#'+tag,{exact:true}).last();
  await label.click();
  await tagsTitle.waitFor({state:'hidden'});
}
async function closeTags(){
 const close=page.getByRole('button',{name:'Close',exact:true}).filter({visible:true});
 if(await close.count()===1)await close.click();
 else await page.getByTitle('Close',{exact:true}).filter({visible:true}).last().click();
 await tagsTitle.waitFor({state:'hidden'});
}
try {
  await page.goto(origin+'/shorts',{waitUntil:'domcontentloaded'});
  await title('Artwork exact fixture').waitFor();
  await raf();await page.waitForTimeout(300);
  const before={...count};
  stats.initialCards=await feed.locator('article').count();
  await measured('tagsOpenMs',async()=>{
    await tagBtn.click();
    await tagsTitle.waitFor();
    await tagTiles.first().waitFor();
  });
  stats.tagsMounted=await tagTiles.count();
  if(!process.env.BASELINE) assert.ok(stats.tagsMounted<=60,shorten(stats));
  const showMore=page.getByRole('dialog',{name:'Shorts Tags'}).getByRole('button',{name:/show more tags/i}).filter({visible:true});
  if(!process.env.BASELINE) {
    await showMore.first().click();
    assert.ok(await tagTiles.count()>stats.tagsMounted);
    assert.ok(await tagTiles.count()<=120);
  }
  await measured('tagSearchMs',async()=>{
    await tagSearch().fill('beyondinitialpage');
    await page.getByText('#beyondinitialpage',{exact:true}).last().waitFor();
  });
  stats.beyondFirstPage=true;
  if(!process.env.BASELINE) {
    await tagSearch().press('Escape');
    await tagsTitle.waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.activeElement?.id==='shorts-mobile-floating-tags');
  }else await closeTags();

  await measured('drawerOpenMs',async()=>{
    await filterBtn.click();
    await filter.waitFor();
    await filterTiles.first().waitFor();
  });
  stats.drawerMounted=await filterTiles.count();
  if(!process.env.BASELINE) {
    assert.ok(stats.drawerMounted<=60,shorten(stats));
    await filterSearch().fill('beyondinitialpage');
    await filter.getByTitle('Filter feed by #beyondinitialpage',{exact:true}).waitFor();
    await filterSearch().fill('art');
  }
  await measured('selectArtMs',async()=>{
    await filter.getByTitle('Filter feed by #art',{exact:true}).click();
    await filter.waitFor({state:'hidden'});
    await title('Artwork exact fixture').waitFor();
  });
  choices.prefixFalsePositive=await title('Artist prefix fixture').isVisible();
  if(!process.env.BASELINE)assert.equal(choices.prefixFalsePositive,false,'Selecting #art must not match #artist');

  // Clear the selected tag by selecting Discover again and exercise Hot + live search.
  await page.locator('#shorts-nav-all-btn').click();
  await page.locator('#shorts-nav-hot-btn').click();
  await feed.getByRole('button',{name:/search/i}).first().click();
  await search.waitFor();
  const pattern='common passage';
  await measured('hotTypeMs',async()=>await search.pressSequentially(pattern,{delay:12}));
  await measured('hotNarrowMs',async()=>{
    await search.fill('unique-row-0240');
    await page.locator('#snap-reader-fixture-story-240').waitFor();
  });
  assert.equal(await feed.locator('article').count(),1);

  // Rapid input changes must not show stale results or reopen paging.
  await search.fill('unique-row-0100');
  await search.fill('nonexistent fixture');
  await search.fill('unique-row-0200');
  await page.locator('#snap-reader-fixture-story-200').waitFor();
  assert.equal(await feed.locator('article').count(),1);
  assert.deepEqual({catalog:count.catalog,containers:count.containers},{catalog:before.catalog,containers:before.containers});
  const ev=await page.evaluate(()=>window.fixtureEntries);
  const interaction=ev.filter(e=>e.type==='event'&&['click','keydown','input'].includes(e.name)).map(e=>e.duration).sort((a,b)=>a-b);
  const tasks=ev.filter(e=>e.type==='longtask').map(e=>e.duration);
  Object.assign(stats,{catalogCalls:count.catalog,containerCalls:count.containers,extraCatalogDuringFilter:count.catalog-before.catalog,extraContainersDuringFilter:count.containers-before.containers,
    eventP50:interaction[Math.floor(interaction.length*.5)]||0,eventP95:interaction[Math.floor(interaction.length*.95)]||0,eventSamples:interaction.length,
    longTaskCount:tasks.length,longTaskMax:Math.round(Math.max(0,...tasks)),totalLongTaskMs:Math.round(tasks.reduce((a,b)=>a+b,0)),...choices});
  assert.deepEqual(pageErrors,[]);assert.equal(count.writes,0);
  console.log(JSON.stringify(stats,null,2));
}catch(error){
  console.error('perf diagnostic',JSON.stringify({stats,choices,count,pageErrors,rankedNames}), (await page.locator('main').innerText().catch(()=>'' )).slice(0,1700));
  throw error;
}finally{await browser.close()}
