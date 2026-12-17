/* Production Shorts interface and pagination smoke test with mocked Hive.
 * npm run build
 * npm install --prefix /tmp/vision-shorts-qa-browser playwright-core @sparticuz/chromium
 * node scripts/smoke/shorts-interface.mjs dist
 * Set BROWSER_FIXTURE_ROOT to reuse local test dependencies, or BASELINE=1 for old labels.
 */
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, statSync} from 'node:fs';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(resolve(process.env.BROWSER_FIXTURE_ROOT || '/tmp/vision-shorts-qa-browser','package.json'));
const {chromium}=require('playwright-core');
const {default: bin}=await import(require.resolve('@sparticuz/chromium'));
const dist=resolve(process.argv[2]);
const origin='https://shorts-fixture.invalid';
const browser=await chromium.launch({executablePath:await bin.executablePath(),args:bin.args,headless:true});
const shots=process.env.SHORTS_SCREEN_DIR;
if(shots)mkdirSync(shots,{recursive:true});
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+Xm5sAAAAASUVORK5CYII=','base64');
const postAuthor='fixture-writer', actor='fixture-reader', followedAuthor='fixture-friend';
const fixtureTitle='Morning field notes';
const hiddenBody='Basalt noise sample';
const date=(n=0)=>new Date(Date.now()-n*60_000).toISOString().replace(/\.\d{3}Z$/,'');
const snap=(permlink,body,extra={})=>({
  author:postAuthor,permlink,parent_author:'peak.snaps',parent_permlink:'snap-container-1', created:date(), title:'',
  body,post_id:399,depth:1,category:'hive-124838',community:'hive-124838',net_rshares:0,payout:0,author_reputation:50,
  active_votes:[],replies:[],children:0,is_paidout:false,json_metadata:'{}',pending_payout_value:'0.000 HBD',...extra,
});
const container=(n,children=1)=>({author:'peak.snaps',permlink:'snap-container-'+n,created:date(n),title:'Container '+n,children});
const tweet=snap('field-notes',fixtureTitle+'\n\n![Safe fixture photo](https://images.hive.blog/shorts-fixture.png)\n\n![Unlisted fixture photo](https://unlisted.invalid/shorts-fixture.png)\n\n#art-history',{children:1});
const rootReply=snap('branch','Thread reply fixture',{author:followedAuthor,parent_author:postAuthor,parent_permlink:tweet.permlink,depth:2,children:1});
const nested=snap('sub-branch','Nested thread fixture',{author:actor,parent_author:followedAuthor,parent_permlink:rootReply.permlink,depth:3});
const readOne=snap('my-first-snap','My fixture snap',{author:actor,children:1});
const toMe=snap('reply-to-me','Replies tab fixture',{author:followedAuthor,parent_author:actor,parent_permlink:readOne.permlink,depth:2});
const followingSnap=snap('from-followed','Following tab fixture',{author:followedAuthor});
const rows=[tweet,snap('second',hiddenBody,{created:date(1)}),...Array.from({length:13},(_,i)=>
  snap('note-'+i,'Archive note fixture '+i+(i===5?'\n\n'+('unbrokentext'.repeat(64)):''),{created:date(2+i)}))];
const keyed=(...items)=>Object.fromEntries(items.map(item=>[item.author+'/'+item.permlink,item]));

async function open(width,{catalog,contents,outage,direct,height=860,locale='en',theme='light',holdFirstDiscussion=false}={}){
  const ctx=await browser.newContext({viewport:{width,height}});
  const log={catalog:[],container:[],discussions:[],images:[],rpc:[],errors:[],broadcast:[]};
  let broken=Boolean(outage);
  let discussionOffline=false;
  let releaseDiscussion;
  let firstDiscussion = holdFirstDiscussion ? new Promise(resolve => { releaseDiscussion = resolve; }) : null;
  await ctx.addInitScript(({username,locale,theme})=>{
    try{
      localStorage.setItem('nebulosa_ui_locale',locale);
      localStorage.setItem('nebulosa_theme',theme);
      localStorage.setItem('hive_keychain_user',JSON.stringify({username,hasKeychain:true,avatar:'',isDemo:false}));
    }catch{}
    window.fixtureWrites=[];
    // This only records unexpected attempts; it can neither sign nor submit transactions.
    window.hive_keychain={requestHandshake:cb=>cb(),requestPost:(...v)=>{window.fixtureWrites.push(v.slice(0,-1));v.at(-1)({success:false,message:'Writes disabled in smoke fixture'});}};
  },{username:actor,locale,theme});
  const rpc=({method,params,id})=>{
    let result=[];
    log.rpc.push(method);
    const pair=Array.isArray(params)?params.slice(0,2).join('/'):params?.author+'/'+params?.permlink;
    if(discussionOffline&&pair===postAuthor+'/'+tweet.permlink&&/(get_discussion|get_content)/.test(method)){
      return {jsonrpc:'2.0',id,error:{message:'Discussion temporarily unavailable in fixture'}};
    }
    if(/broadcast/i.test(method))log.broadcast.push(method);
    if(method==='bridge.get_account_posts'){
      if(params?.account==='peak.snaps'){
        log.catalog.push(params?.start_permlink||'');
        result=catalog?catalog(params):[container(1,rows.length)];
      }else if(params?.sort==='comments'&&params?.account===actor)result=[readOne];
      else if(params?.sort==='comments'&&params?.account===followedAuthor)result=[followingSnap];
    }
    if(method==='condenser_api.get_content_replies'||method==='bridge.get_content_replies'){
      const [author,permlink]=Array.isArray(params)?params:[params?.author,params?.permlink];
      if(author==='peak.snaps'){
        const n=Number(permlink.slice('snap-container-'.length));
        log.container.push(n);
        if(broken&&n===outage){broken=false;return {jsonrpc:'2.0',id,error:{message:'not found in offline fixture'}};}
        result=contents?contents(n):rows;
      }else if(author===postAuthor&&permlink===tweet.permlink) result=[rootReply];
      else if(author===followedAuthor&&permlink===rootReply.permlink)result=[nested];
      else if(author===actor&&permlink===readOne.permlink)result=[toMe];
    }
    if(method==='bridge.get_discussion'){
      const key=params?.author+'/'+params?.permlink;
      log.discussions.push(key);
      if(key===postAuthor+'/'+tweet.permlink)result=keyed(tweet,rootReply,nested);
      if(key===followedAuthor+'/'+rootReply.permlink)result=keyed(rootReply,nested);
      if(key===actor+'/'+readOne.permlink)result=keyed(readOne,toMe);
      if(key.startsWith(postAuthor+'/note-')) {
        const row=rows.find(item=>item.author+'/'+item.permlink===key);
        if(row)result=keyed(row);
      }
    }
    if(method==='bridge.get_post'||method==='condenser_api.get_content'){
      const key=Array.isArray(params)?params.join('/'):params?.author+'/'+params?.permlink;
      result=keyed(...rows,rootReply,nested,readOne,toMe)[key]||null;
    }
    if(method==='condenser_api.get_following') result=[{following:followedAuthor}];
    if(method==='condenser_api.get_accounts')result=(params?.[0]||[]).map(name=>({name,last_post:date(),reputation:'0',vesting_shares:'1.000000 VESTS',last_vote_time:date()}));
    if(method==='bridge.get_profile')result={name:params?.account,metadata:{profile:{}},stats:{following:0,followers:0}};
    if(method==='condenser_api.get_dynamic_global_properties')result={head_block_number:250,total_vesting_fund_hive:'1000.000 HIVE',total_vesting_shares:'1000.000000 VESTS'};
    return {jsonrpc:'2.0',id:id??1,result};
  };
  await ctx.route(/.*/,async route=>{
    const req=route.request();
    if(req.url().startsWith(origin+'/')){
      const filename=resolve(dist,'.'+new URL(req.url()).pathname);
      const file=filename.startsWith(dist+'/')&&existsSync(filename)&&statSync(filename).isFile()?filename:dist+'/index.html';
      return route.fulfill({path:file});
    }
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(req.resourceType()==='image'){log.images.push(req.url());return route.fulfill({headers,body:pixel,contentType:'image/png'});}
    let payload;try{payload=req.postDataJSON()}catch{}
    const methods=Array.isArray(payload)?payload:[payload];
    if(firstDiscussion&&methods.some(item=>item?.method==='bridge.get_discussion'&&item.params?.permlink===tweet.permlink)){
      const waiting=firstDiscussion;
      firstDiscussion=null;
      await waiting;
    }
    return route.fulfill({headers,json:Array.isArray(payload)?payload.map(rpc):payload?.method?rpc(payload):[]});
  });
  const page=await ctx.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror',err=>log.errors.push(err.message));
  await page.goto(origin+(direct||'/shorts'),{waitUntil:'domcontentloaded'});
  return{page,ctx,log,releaseDiscussion:()=>releaseDiscussion?.(),setDiscussionOffline:value=>{discussionOffline=value}};
}

const feed=page=>page.locator('.shorts-page').first();
const feedText=(page,text)=>feed(page).getByText(text,{exact:true}).first();
const older=page=>feed(page).getByRole('button',{name:/Load older snaps/i}).first();
const end=page=>feed(page).getByText(/you.re up to date/i).first();
const retry=page=>feed(page).getByRole('button',{name:/^Retry$/}).first();

async function clean(env){
  assert.deepEqual(env.log.errors,[]);
  assert.deepEqual(env.log.broadcast,[]);
  assert.deepEqual(await env.page.evaluate(()=>window.fixtureWrites),[]);
}
async function noOverflow(page){
  const size=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));
  assert.ok(size.scroll<=size.width+1,JSON.stringify(size));
  return size;
}
async function screenshot(page,name){
  if(shots)await page.screenshot({path:resolve(shots,name+'.png')});
}
async function control(page,id,label){
  const mobile=page.locator('#shorts-nav-'+id+'-btn');
  if(await mobile.isVisible())return mobile;
  return page.getByLabel('Shorts feed navigation',{exact:true}).getByRole('button',{name:label,exact:true});
}
async function source(page,id,label,text){
  const button=await control(page,id,label);
  await button.click();
  await feedText(page,text).waitFor();
  const active=(await button.getAttribute('aria-pressed'))==='true'||(await button.getAttribute('aria-current'))==='page';
  assert.equal(active,true,label+' did not become active');
}

async function interfaceTest(width){
  const env=await open(width);
  const{page,ctx,log}=env;
  try{
    await feedText(page,fixtureTitle).waitFor();
    await noOverflow(page);
    const policy=await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    assert.match(policy,/script-src 'self'/);
    assert.match(policy,/img-src '[^']+' data: blob: https:\/\/wsrv\.nl/);
    const photos=feed(page).locator('img[src*="shorts-fixture.png"]');
    for(const url of await photos.evaluateAll(images=>images.map(img=>img.getAttribute('src')))){
      const parsed=new URL(url,origin);
      assert.equal(parsed.hostname,'wsrv.nl');
      assert.equal(parsed.searchParams.get('url'),'https://images.hive.blog/shorts-fixture.png');
    }
    assert.ok(await photos.count()>0,'Allowed photo never rendered through proxy');
    assert.ok(!log.images.some(url=>url.includes('unlisted.invalid')||url.startsWith('https://images.hive.blog/shorts-fixture.png')));
    const cardBox=await page.locator('#snap-'+postAuthor+'-'+tweet.permlink).boundingBox();
    assert.ok(cardBox?.width,'No rendered card geometry');
    if(!process.env.BASELINE&&width>=1024) {
      assert.equal(await page.locator('#shorts-nav-all-btn').isVisible(),false,'Desktop source groups should not be duplicated');
      assert.equal(await page.locator('#shorts-fab-compose-btn').isVisible(),false,'Desktop action should not be duplicated');
    }
    await screenshot(page,'shorts-'+width+'-feed');
    await source(page,'hot','Hot',fixtureTitle);
    await source(page,'feed','Following','Following tab fixture');
    await source(page,'replies','Replies','Replies tab fixture');
    await source(page,'all','Discover',fixtureTitle);

    const search=feed(page).locator('#shorts-search-input');
    if(!process.env.BASELINE){
      if(!await search.isVisible())await feed(page).getByRole('button',{name:/search/i}).first().click();
      await search.fill('Basalt noise sample');
      await feedText(page,hiddenBody).waitFor();
      assert.ok(!await feedText(page,fixtureTitle).isVisible());
      await search.fill('');
      await feedText(page,fixtureTitle).waitFor();
      await search.blur();
    }
    const filter=await control(page,'filter','Filters');
    await filter.click();
    const drawer=page.getByRole('dialog',{name:'Shorts Filter'});
    await drawer.waitFor();
    await noOverflow(page);
    await drawer.getByRole('button',{name:/^Noise Words/}).click();
    await drawer.locator('#noise-word-input').fill('basalt');
    await drawer.getByRole('button',{name:'Add',exact:true}).click();
    await drawer.getByTitle('Close filter drawer').click();
    await drawer.waitFor({state:'hidden'});
    assert.ok(!await feedText(page,hiddenBody).isVisible());
    await feedText(page,fixtureTitle).waitFor();

    const fab=page.locator('#shorts-fab-compose-btn');
    const launch=await fab.isVisible()?fab:page.getByLabel('Shorts feed navigation',{exact:true}).getByRole('button',{name:/Write (a )?Snap/i});
    await launch.click();
    const composer=page.locator('#shorts-composer-textarea');
    await composer.fill('Mock draft only');
    await noOverflow(page);
    await page.getByRole('button',{name:'Close composer',exact:true}).click();
    await composer.waitFor({state:'hidden'});
    if(!process.env.BASELINE){
      await launch.click();
      await composer.waitFor();
      await composer.press('Escape');
      await composer.waitFor({state:'hidden'});
      await page.waitForFunction(el=>el===document.activeElement,await launch.elementHandle(),{timeout:2500});
    }

    const details=feed(page).getByRole('button',{name:process.env.BASELINE?'View 1 reply':'View 1 comment',exact:true}).first();
    await details.click();
    assert.equal(new URL(page.url()).pathname,'/shorts/@'+postAuthor+'/'+tweet.permlink);
    await page.locator('[data-short-reply]').getByText('Thread reply fixture',{exact:true}).first().waitFor();
    await page.locator('[data-short-reply]').getByText('Nested thread fixture',{exact:true}).first().waitFor();
    await noOverflow(page);
    await screenshot(page,'shorts-'+width+'-detail');
    await page.getByTitle('Refresh discussion').click();
    await page.locator('[data-short-reply]').getByText('Thread reply fixture',{exact:true}).first().waitFor();
    if(width===393){
      await page.getByTitle('Refresh discussion').isEnabled();
      env.setDiscussionOffline(true);
      await page.getByTitle('Refresh discussion').click();
      const detailRetry=page.getByRole('button',{name:'Retry',exact:true});
      await detailRetry.waitFor();
      await page.locator('[data-short-reply]').getByText('Thread reply fixture',{exact:true}).first().waitFor();
      env.setDiscussionOffline(false);
      await detailRetry.click();
      await detailRetry.waitFor({state:'hidden'});
      const branch=page.locator('[data-short-reply="'+followedAuthor+'/'+rootReply.permlink+'"]');
      await branch.getByRole('button',{name:'View thread',exact:true}).click();
      assert.equal(new URL(page.url()).pathname,'/shorts/@'+followedAuthor+'/'+rootReply.permlink);
      await page.locator('[data-short-reply]').getByText('Nested thread fixture',{exact:true}).first().waitFor();
      await page.getByRole('button',{name:'Back to parent snap (@'+postAuthor+')'}).click();
      assert.equal(new URL(page.url()).pathname,'/shorts/@'+postAuthor+'/'+tweet.permlink);
    }
    await page.getByRole('button',{name:'Back to Shorts feed'}).click();
    await feedText(page,fixtureTitle).waitFor();
    assert.equal(new URL(page.url()).pathname,'/shorts');
    assert.ok(!await feedText(page,hiddenBody).isVisible(),'Filter was lost when navigating back');
    await clean(env);
    console.log(width+'px: author + safe photo, tabs, local noise filter, composer open/close, thread/reply refresh + Back; no horizontal overflow'+(!process.env.BASELINE?', feed search':'')+'; first card starts y='+Math.round(cardBox.y));
  } catch(error){
    console.error('Interface diagnostic',width,log,(await page.locator('main').innerText().catch(()=>'' )).slice(0,1800));
    throw error;
  }finally{await ctx.close();}
}

async function deepLinkAndScroll(){
  const env=await open(393,{direct:'/shorts/@'+postAuthor+'/'+tweet.permlink});
  const {page,ctx}=env;
  try{
    await page.locator('[data-short-reply]').getByText('Nested thread fixture',{exact:true}).first().waitFor();
    await noOverflow(page);
    await page.getByRole('button',{name:'Back to Shorts feed'}).click();
    const archive=page.locator('#snap-'+postAuthor+'-note-7');
    await archive.waitFor();
    await archive.scrollIntoViewIfNeeded();
    const jump=archive.getByRole('button',{name:process.env.BASELINE?'View 0 replies':'View 0 comments',exact:true});
    await jump.click();
    const before=await page.evaluate(()=>Number(sessionStorage.getItem('nebulosa_shorts_scroll')));
    assert.ok(before>0,'Fixture needs a saved nonzero scroll position');
    await page.getByRole('button',{name:'Back to Shorts feed'}).click();
    await archive.waitFor();
    await page.waitForFunction(expected=>Math.abs(scrollY-expected)<8,before,{timeout:3000});
    await clean(env);
    console.log('393px: direct thread opens on reload, and Back restores a scrolled feed position ('+before+'px).');
  }finally{await ctx.close();}
}

async function countStatus() {
  const env=await open(320,{holdFirstDiscussion:true});
  const {page,ctx}=env;
  try {
    await feed(page).getByRole('button',{name:'View 1 comment',exact:true}).first().click();
    await page.getByRole('link',{name:'Loading comments…',exact:true}).waitFor();
    assert.equal(await page.getByRole('link',{name:'View 0 comments',exact:true}).count(),0);
    env.setDiscussionOffline(true);
    env.releaseDiscussion();
    await page.getByRole('link',{name:'Comments unavailable',exact:true}).waitFor({timeout:15_000});
    assert.equal(await page.getByRole('link',{name:'View 0 comments',exact:true}).count(),0);
    env.setDiscussionOffline(false);
    await page.getByRole('button',{name:'Retry',exact:true}).click();
    await page.getByRole('link',{name:'View 2 comments',exact:true}).waitFor();
    await page.getByRole('button',{name:'#art-history',exact:true}).click();
    await page.waitForURL('**/shorts');
    await feedText(page,fixtureTitle).waitFor();
    assert.equal(await feed(page).locator('article').count(),1);
    assert.ok(await page.evaluate(()=>window.scrollY)<10,'Clicking a hashtag should show the filtered feed from the top');
    await noOverflow(page);
    await clean(env);
    console.log('320px: loading, unavailable and known comment totals stay distinct; retry updates the badge; a detail hashtag opens the filtered feed.');
  } finally {
    env.releaseDiscussion();
    await ctx.close();
  }
}

async function portugueseDark(){
  const zero=snap('count-zero','No comments fixture');
  const multiple=snap('count-many','Twelve comments fixture',{children:12});
  const env=await open(320,{locale:'pt',theme:'dark',
    catalog:()=>[container(1,3)], contents:()=>[tweet,zero,multiple],
  });
  try{
    await feedText(env.page,fixtureTitle).waitFor();
    assert.equal(await env.page.locator('html').evaluate(root=>root.classList.contains('dark')),true);
    for(const [id,label] of [['all','Descobrir'],['feed','Seguindo'],['hot','Em alta'],['replies','Respostas']]){
      const tab=env.page.locator('#shorts-nav-'+id+'-btn');
      assert.match((await tab.innerText()).trim(),new RegExp(label,'i'));
      const box=await tab.boundingBox();
      assert.ok(box&&box.x>=0&&box.x+box.width<=321,label+' clipped at 320px');
    }
    await noOverflow(env.page);
    if(!process.env.BASELINE) {
      for(const [item,label] of [[zero,'0 comentários'],[tweet,'1 comentário'],[multiple,'12 comentários']]){
        const card=env.page.locator('#snap-'+item.author+'-'+item.permlink);
        const action=card.getByRole('button',{name:'Ver '+label,exact:true});
        const pill=action.locator('.snap-comment-count');
        await pill.waitFor();
        assert.equal((await pill.textContent()).replace(/\s+/g,' ').trim(),label);
        const cardBox=await card.boundingBox();
        const pillBox=await pill.boundingBox();
        const rowBounds=await card.locator('.shorts-action-row').evaluate(row=>{
          const rects=[...row.children].map(el=>el.getBoundingClientRect());
          return Math.max(...rects.map(rect=>rect.top))-Math.min(...rects.map(rect=>rect.top));
        });
        assert.ok(pillBox&&cardBox&&pillBox.x>=cardBox.x&&pillBox.x+pillBox.width<=cardBox.x+cardBox.width, label+' count pill clipped');
        assert.ok(rowBounds<=14,label+' actions wrap at 320px');
      }
    }
    await screenshot(env.page,'shorts-320-pt-dark');
    await clean(env);
    console.log('320px: Portuguese dark theme, all tabs and visible 0/1/12 comment counts fit.');
  }finally{await env.ctx.close();}
}

async function pagination(){
  const waiting=await open(393,{
    catalog:()=>[container(1,0),container(2,0),container(3,1)],
    contents:n=>n===3?[snap('older','Older populated container fixture',{parent_permlink:'snap-container-3'})]:[],
  });
  try{
    await feedText(waiting.page,'Older populated container fixture').waitFor();
    assert.deepEqual(waiting.log.container,[1,2,3]);await clean(waiting);
  }finally{await waiting.ctx.close();}

  const tall=await open(1366,{
    height:3800,
    catalog:params=>Array.from({length:10},(_,i)=>container((params.start_permlink?Number(params.start_permlink.replace('snap-container-','')):1)+i)),
    contents:n=>[snap('page-'+n,'Scroll container fixture '+n,{parent_permlink:'snap-container-'+n})],
  });
  try{
    await feedText(tall.page,'Scroll container fixture 1').waitFor();
    await tall.page.waitForTimeout(500);
    const before=tall.log.container.length;
    await tall.page.waitForTimeout(550);
    assert.equal(tall.log.container.length,before);
    assert.ok(before<=3,'Too many automatic loads: '+JSON.stringify(tall.log.container));
    await older(tall.page).click();
    await feedText(tall.page,'Scroll container fixture '+(before+1)).waitFor();await clean(tall);
  }finally{await tall.ctx.close();}

  const stalled=await open(393,{catalog:()=>Array.from({length:10},(_,i)=>container(i+1,0)),contents:()=>[]});
  try{
    await older(stalled.page).or(end(stalled.page)).first().waitFor();
    for(let i=0;i<8&&!await end(stalled.page).isVisible();i++){
      await older(stalled.page).click();
      await older(stalled.page).or(end(stalled.page)).first().waitFor();
    }
    await end(stalled.page).waitFor();
    assert.deepEqual(stalled.log.catalog,['','snap-container-10']);
    assert.deepEqual(stalled.log.container,[1,2,3,4,5,6,7,8,9,10]);await clean(stalled);
  }finally{await stalled.ctx.close();}

  const failed=await open(393,{catalog:()=>[container(1,0),container(2,1)],outage:2,contents:n=>n===2?[snap('fixed','Retry fixture',{parent_permlink:'snap-container-2'})]:[]});
  try{
    await retry(failed.page).waitFor();
    await failed.page.waitForTimeout(400);
    assert.deepEqual(failed.log.container,[1,2]);
    await retry(failed.page).click();
    await feedText(failed.page,'Retry fixture').waitFor();
    assert.deepEqual(failed.log.catalog,['']);
    assert.deepEqual(failed.log.container,[1,2,2]);await clean(failed);
  }finally{await failed.ctx.close();}
  console.log('Pagination: first two empty skipped; tall viewport bounded and manual older control works; repeated cursor stopped; retry targeted one failed read only.');
}

try{
  for(const width of [320,393,1024,1440]) await interfaceTest(width);
  await deepLinkAndScroll();
  await pagination();
  await portugueseDark();
  if(!process.env.BASELINE)await countStatus();
}finally{await browser.close();}
