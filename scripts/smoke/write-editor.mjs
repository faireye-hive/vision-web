/* Production authoring smoke tests using only mocked Hive/Keychain.
 * npm run build
 * npm install --prefix /tmp/vision-csp-browser playwright-core @sparticuz/chromium
 * node scripts/smoke/write-editor.mjs dist
 * Override BROWSER_FIXTURE_ROOT to use a different test dependency directory.
 */
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, statSync} from 'node:fs';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';

const require = createRequire(resolve(process.env.BROWSER_FIXTURE_ROOT || '/tmp/vision-csp-browser', 'package.json'));
const {chromium}=require('playwright-core');
const {default: chromiumBinary}=await import(require.resolve('@sparticuz/chromium'));
const dist=resolve(process.argv[2]);
const origin='https://writer-fixture.invalid';
const screenshotDir=process.env.WRITE_SCREEN_DIR;
if(screenshotDir) mkdirSync(screenshotDir,{recursive:true});
const browser=await chromium.launch({executablePath:await chromiumBinary.executablePath(),args:chromiumBinary.args,headless:true});
const community='hive-765432';
const author='nebulosa-writer';
const account={name:author, reputation:'0', vesting_shares:'1.000000 VESTS', received_vesting_shares:'0.000000 VESTS', delegated_vesting_shares:'0.000000 VESTS', balance:'0.000 HIVE',hbd_balance:'0.000 HBD',posting_json_metadata:'{}',json_metadata:'{}'};
const categoryEvent={app:'nebulosa-community',version:1,type:'settings',community,actor:'sample-contributor',settings:{categories:[{id:'field-notes',label:'Field notes'}],flairs:[{id:'report',label:'Report'}],subtags:['fixture-lab']}};
const communityInfo={id:765432,name:community,title:'Fieldwork Club',about:'Authoring fixture',subscribers:42,sum_pending:0,team:[['sample-contributor','owner','']],lang:'pt'};
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+Xm5sAAAAASUVORK5CYII=','base64');
const markdown=['**Travel journal**','', '## A new chapter','', '- first fixture bullet','- second fixture bullet','', '![Trusted fixture](https://images.hive.blog/fixture-sun.png)', '', '![Unlisted fixture](https://example.invalid/fixture-sun.png)', '', '`'.repeat(3), 'Long code '.repeat(30), '`'.repeat(3), '', 'word'.repeat(60)].join('\n');
const textTitle='The small screens journal';

async function open(width, mode='native', path='/write'){
  const ctx=await browser.newContext({viewport:{width,height:860}});
  const errors=[],rpcCalls=[],images=[];
  await ctx.addInitScript(({mode,author})=>{
    try {
      localStorage.setItem('nebulosa_ui_locale','en');
      if (mode !== 'guest') localStorage.setItem('hive_keychain_user',JSON.stringify({username:author,avatar:'',hasKeychain:true,isDemo:mode==='demo'}));
    } catch {}
    window.__writerMock={ posts:[], encodes:[], accepted:false, bridgeHandshakes:0 };
    if(mode==='storage-blocked'){
      const write=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){
        if(key.startsWith('hive_draft_'))throw new DOMException('Storage unavailable in fixture','QuotaExceededError');
        return write.call(this,key,value);
      };
    }
    const post=payload=>{ window.__writerMock.posts.push(payload); return {success:window.__writerMock.accepted,message:window.__writerMock.accepted?'Mock accepted':'Mock declined'}; };
    const encode=payload=>{ window.__writerMock.encodes.push(payload); return {success:true,result:'#fixture-encrypted-body'}; };
    if(mode==='native') window.hive_keychain={
      requestHandshake: cb=>cb(),
      requestPost:(username,title,body,parent_perm,parent_username,json_metadata,permlink,comment_options,cb)=>
        cb(post({username,title,body,parent_perm,parent_username,json_metadata,permlink,comment_options})),
      requestEncodeMessage:(username,receiver,message,method,cb)=>cb(encode({username,receiver,message,method})),
    };
    if(mode==='bridge'){
      document.addEventListener('swHandshake_hive',()=>{
        window.__writerMock.bridgeHandshakes++;
        window.postMessage({type:'hive_keychain_handshake'},window.location.origin);
      });
      document.addEventListener('swRequest_hive',event=>{
        const data=event.detail;
        const response=data.type==='post'?post(data):data.type==='encode'?encode(data):{success:false,message:'Unrecognized mock request'};
        window.postMessage({type:'hive_keychain_response',response:{...response,request_id:data.request_id}},window.location.origin);
      });
    }
  },{mode,author});

  await ctx.route(/.*/,async route=>{
    const req=route.request();
    if(req.url().startsWith(origin+'/')){
      const pathname=new URL(req.url()).pathname;
      const filename=resolve(dist,'.'+pathname);
      const file=filename.startsWith(dist+'/')&&existsSync(filename)&&statSync(filename).isFile()?filename:dist+'/index.html';
      return route.fulfill({path:file});
    }
    if(req.method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    if(req.resourceType()==='image'){
      images.push(req.url());
      return route.fulfill({status:200,headers:cors,body:pixel,contentType:'image/png'});
    }
    if(req.method()==='GET'&&new URL(req.url()).pathname.includes('/operations/custom_json/neb.community.')){
      return route.fulfill({headers:cors,json:[{id:'501',custom_id:'neb.community.'+community,required_posting_auths:['sample-contributor'],json:JSON.stringify(categoryEvent)}]});
    }
    let body;
    try{body=req.postDataJSON()}catch{}
    const rpc=({method,params,id})=>{
      rpcCalls.push({method,params});
      let result=[];
      switch(method){
        case 'condenser_api.get_accounts': result=(params?.[0]||[]).includes(author)?[account]:[];break;
        case 'bridge.get_profile': result={name:params?.account,metadata:{profile:{}},stats:{followers:0,following:0}};break;
        case 'condenser_api.get_dynamic_global_properties': result={head_block_number:300,total_vesting_fund_hive:'1000.000 HIVE',total_vesting_shares:'1000.000000 VESTS'};break;
        case 'bridge.list_all_subscriptions': result=[[community,'Fieldwork Club','guest','']];break;
        case 'bridge.list_communities':result=[communityInfo];break;
        case 'bridge.get_community':result=params?.name===community?communityInfo:null;break;
        case 'condenser_api.get_trending_tags': result=[{name:'fixture-notes',comments:3},{name:'hive',comments:2}];break;
        case 'bridge.get_post':
          result=params?.permlink==='existing-article'&&params?.author===author?{author,permlink:'existing-article',body:'Already exists.'}:null;break;
      }
      return {jsonrpc:'2.0',id:id??1,result};
    };
    return route.fulfill({headers:cors,json:Array.isArray(body)?body.map(rpc):body?.method?rpc(body):[]});
  });
  const page=await ctx.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror',err=>errors.push(err.message));
  await page.goto(origin+path,{waitUntil:'domcontentloaded'});
  const writer=page.locator('#write-page');
  await writer.waitFor();
  return {page,ctx,writer,errors,rpcCalls,images,width};
}

const dimensions=async env=>env.page.evaluate(()=>{
  const root=document.querySelector('#write-page');
  const title=document.querySelector('#write-title');
  const body=document.querySelector('#post-editor-textarea');
  const article=document.querySelector('#write-page .article-body');
  const editor=body?.getBoundingClientRect();
  return {vw:innerWidth,scrollWidth:document.documentElement.scrollWidth,rootWidth:root.clientWidth,rootScrollWidth:root.scrollWidth,
    titleTop:Math.round(title?.getBoundingClientRect().top||0), editorTop:Math.round(editor?.top||0),editorWidth:Math.round(editor?.width||0),
    previewWidth:Math.round(article?.getBoundingClientRect().width||0),
    previewScrollWidth:article?.scrollWidth||0,previewClientWidth:article?.clientWidth||0};
});
function assertNoOverflow(view) {
  if(process.env.BASELINE)return;
  assert.ok(view.scrollWidth<=view.vw+1,'Page overflow: '+JSON.stringify(view));
  assert.ok(view.rootScrollWidth<=view.rootWidth+1,'Writer overflow: '+JSON.stringify(view));
}
const draft=env=>env.page.evaluate(()=>Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith('hive_draft_')).map(k=>[k,localStorage[k]])));
const control=env=>({
  title:env.writer.locator('#write-title'), body:env.writer.locator('#post-editor-textarea'),
  publish:env.writer.getByRole('button',{name:'Publish',exact:true}).first(),
  settings:env.writer.getByRole('button',{name:'Publish Options',exact:true}).first(),
  article:env.writer.locator('.article-body').last(),
});
async function ensureSetting(env,name){
  const field=env.writer.locator('#write-'+name);
  if(!await field.isVisible()) await control(env).settings.click();
  await field.waitFor();
  return field;
}
async function assertValue(input,value){assert.equal(await input.inputValue(),value);}

async function layout(width){
  const env=await open(width);
  const {page,writer,ctx,images,errors}=env;
  const c=control(env);
  try{
    await c.title.waitFor();
    assert.equal(await c.publish.isEnabled(),false);
    assertNoOverflow(await dimensions(env));
    await c.title.fill(textTitle);
    await c.body.fill('Travel journal');
    await c.body.evaluate(el=>{el.focus();el.setSelectionRange(0,el.value.length)});
    await writer.getByRole('button',{name:/^Bold/}).click();
    await assertValue(c.body,'**Travel journal**');
    await c.body.fill('Notebook');
    await c.body.evaluate(el=>{el.focus();el.setSelectionRange(0,el.value.length)});
    await c.body.press('Control+i');
    await assertValue(c.body,'*Notebook*');
    await c.body.fill(markdown);
    await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
    const beforePreview=await dimensions(env);
    if(screenshotDir) await page.screenshot({path:resolve(screenshotDir,`writer-${width}-editor.png`)});
    if(width<1024){
      assert.equal(await c.article.isVisible(),false);
      await writer.getByRole('button',{name:'Live Preview',exact:true}).click();
      assert.ok(!await c.body.isVisible(),'Mobile preview hides editor');
    } else assert.ok(await c.body.isVisible(),'Desktop renders editor and preview side by side');
    await c.article.locator('strong').getByText('Travel journal',{exact:true}).waitFor();
    assert.equal(await c.article.getByRole('heading',{name:'A new chapter'}).count(),1);
    assert.equal(await c.article.locator('li').count(),2);
    const src=await c.article.getByAltText('Trusted fixture').getAttribute('src');
    assert.equal(new URL(src).hostname,'wsrv.nl');
    assert.equal(new URL(src).searchParams.get('url'),'https://images.hive.blog/fixture-sun.png');
    assert.equal(await c.article.getByAltText('Unlisted fixture').getAttribute('src'),null);
    assert.ok(!images.some(url=>url.startsWith('https://images.hive.blog/fixture-sun.png')||url.startsWith('https://example.invalid/')));
    const preview=await dimensions(env);assertNoOverflow(preview);
    if(screenshotDir) await page.screenshot({path:resolve(screenshotDir,`writer-${width}-preview.png`)});
    if(width<1024) await writer.getByRole('button',{name:'Editor',exact:true}).click();
    const clear=writer.getByRole('button',{name:'Clear Draft',exact:true}).first();
    page.once('dialog',dialog=>dialog.dismiss());
    await clear.click();
    await assertValue(c.body,markdown);
    await page.reload({waitUntil:'domcontentloaded'});
    await c.body.waitFor();
    await assertValue(c.title,textTitle);await assertValue(c.body,markdown);
    assert.equal((await draft(env)).hive_draft_body,markdown);
    const templates=writer.locator('summary').filter({hasText:/Templates/i});
    if(await templates.count() && !await writer.getByRole('button',{name:/^\s*\+?\s*Story\s*$/}).isVisible()) await templates.first().click();
    await writer.getByRole('button',{name:/^\s*\+?\s*Story\s*$/}).click();
    assert.match(await c.body.inputValue(),/What happened/);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({width,editor:beforePreview,preview,csp:await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')}));
  } catch(error){
    console.error('Layout diagnostic',width,await dimensions(env),errors, (await writer.innerText().catch(()=>'' )).slice(0,1100));throw error;
  } finally{await ctx.close();}
}

async function publishFlow(mode){
  const env=await open(393,mode);
  const{page,writer,ctx,errors}=env,c=control(env);
  const stats=()=>page.evaluate(()=>window.__writerMock);
  const text=txt=>writer.getByText(txt,{exact:false}).first();
  try{
    await c.title.fill('Publishing regression fixture');
    await c.body.fill('A local mock article used to check publication and drafts.');
    const dest=await ensureSetting(env,'community');
    if(mode==='bridge'){
      await c.publish.click();
      const install=text(/Install Hive Keychain|Hive Keychain is required to publish/);
      const refused=text('Mock declined');
      await install.or(refused).first().waitFor();
      const initiallyNotDiscovered=await install.isVisible();
      if(!process.env.BASELINE) assert.equal(initiallyNotDiscovered,false,'Mock CSP bridge should be usable on first Publish');
      if(initiallyNotDiscovered) await c.publish.click();
      await refused.waitFor();
      const log=await stats();
      assert.ok(log.bridgeHandshakes>=1,'Mock extension discovered by DOM event');
      assert.equal(log.posts.length,1);assert.equal(log.posts[0].type,'post');
      assert.equal(log.posts[0].body,'A local mock article used to check publication and drafts.');
      assert.equal(await page.evaluate(()=>typeof window.hive_keychain),'undefined');
      console.log('Production CSP + mock browser-extension event bridge: Public publish request delivered and decline kept draft; clicks needed:', initiallyNotDiscovered?2:1);
      return;
    }
    // Community must be loaded from mocked subscriptions and verified settings.
    await dest.locator(`option[value="${community}"]`).waitFor({state:'attached'});
    await dest.selectOption(community);
    const cat=writer.locator('#write-community-category');
    await cat.locator('option[value="field-notes"]').waitFor({state:'attached'});
    assert.equal(await c.publish.isEnabled(),false);
    assert.equal((await stats()).posts.length,0);
    await cat.selectOption('field-notes');
    await (await ensureSetting(env,'post-flair')).selectOption('report');
    const tags=await ensureSetting(env,'tags');
    await tags.fill('fixt');
    const suggestion=writer.locator('#write-tag-suggestions').getByRole('option',{name:'#fixture-notes',exact:true});
    await suggestion.waitFor();
    if(await tags.getAttribute('role')==='combobox'){
      await tags.press('ArrowDown');
      assert.equal(await suggestion.getAttribute('aria-selected'),'true');
      await tags.press('Enter');
    } else await suggestion.click();
    assert.match(await tags.inputValue(),/fixture-notes/);
    await (await ensureSetting(env,'language')).selectOption('pt');
    await (await ensureSetting(env,'payout')).selectOption('100-hp');
    const permlink=await ensureSetting(env,'custom-permlink');
    await permlink.fill('-invalid');
    await c.publish.click();
    await text('Permlink must use lowercase letters').waitFor();
    assert.equal(await page.evaluate(()=>document.activeElement.id),'write-custom-permlink');
    await permlink.fill('existing-article');
    await c.publish.click();
    await text('You already have a post with this permlink').waitFor();
    assert.equal((await stats()).posts.length,0);
    await permlink.fill('regression-fixture');
    await c.publish.click();
    await text('Mock declined').waitFor();
    const state=await stats();
    assert.equal(state.posts.length,1);
    const attempted=state.posts[0], metadata=JSON.parse(attempted.json_metadata), opts=JSON.parse(attempted.comment_options);
    assert.equal(attempted.title,'Publishing regression fixture');
    assert.equal(attempted.parent_perm,community);
    assert.equal(attempted.parent_username,'');
    assert.equal(attempted.permlink,'regression-fixture');
    assert.ok(metadata.tags.includes('fixture-notes')&&metadata.tags.includes('pt'));
    assert.deepEqual(metadata.nebulosa.community,{name:community,category:'field-notes',flair:'report'});
    assert.equal(opts.percent_hbd,0);
    assert.ok((await draft(env)).hive_draft_body);
    const encrypt=await ensureSetting(env,'encrypt-body');
    await encrypt.check();
    if(!process.env.BASELINE) await text('the local draft is not encrypted').waitFor();
    const recipient=await ensureSetting(env,'encrypt-recipient');
    await recipient.fill('invalid recipient');
    await c.publish.click();
    await text('Enter a valid Hive account').waitFor();
    assert.equal((await stats()).posts.length,1);assert.equal((await stats()).encodes.length,0);
    await recipient.fill('fixture-reader');
    await page.evaluate(()=>{window.__writerMock.accepted=true});
    await c.publish.click();
    await text('Successfully published').waitFor();
    const accepted=await stats();
    assert.equal(accepted.posts.length,2);
    assert.equal(accepted.posts[1].body,'#fixture-encrypted-body');
    assert.equal(accepted.encodes[0].receiver,'fixture-reader');
    assert.equal(accepted.encodes[0].method,'Memo');
    assert.equal(Object.keys(await draft(env)).length,0);
    await writer.waitFor({state:'detached',timeout:4000});
    assert.deepEqual(errors,[]);
    console.log('393px: community/category/tag suggestion/flair, payout+language+permlink metadata, duplicate and invalid permlink refusal, cancel preserves draft, mock encrypted publish strips public plaintext from request and clears draft.');
  } catch(error) {
    console.error('Publish diagnostic',mode,errors, await stats(),(await writer.innerText().catch(()=>'' )).slice(0,1300));throw error;
  } finally{await ctx.close();}
}

async function improvedOnly(){
  const blocked=await open(320,'storage-blocked');
  try{
    await control(blocked).title.fill('Local storage disabled');
    await control(blocked).body.fill('This text still remains in the editor.');
    await blocked.writer.getByText(/^Draft (only in memory|could not be fully saved)$/).waitFor();
    assert.equal((await draft(blocked)).hive_draft_body,undefined);
    assert.deepEqual(blocked.errors,[]);
  } finally{await blocked.ctx.close()}
  const direct=await open(393,'native','/write?community='+community);
  try{
    const c=control(direct);
    const dest=await ensureSetting(direct,'community');
    await assertValue(dest,community);
    const cat=direct.writer.locator('#write-community-category');
    await cat.locator('option[value="field-notes"]').waitFor({state:'attached'});
    await c.title.fill('Opened from community');
    await c.body.fill('Community category becomes mandatory.');
    assert.equal(await c.publish.isEnabled(),false);
    await cat.selectOption('field-notes');
    const closer=direct.writer.getByRole('button',{name:'Close publish options'});
    await closer.click();
    assert.equal(await c.settings.getAttribute('aria-expanded'),'false');
    assert.equal(await c.settings.evaluate(el=>el===document.activeElement),true);
    await c.settings.click();
    await assertValue(dest,community);
    await assertValue(cat,'field-notes');
    assert.deepEqual(direct.errors,[]);
  } finally{await direct.ctx.close()}
  console.log('New behavior: storage failure honestly reports memory-only; direct community opens settings, waits for category, keeps selection on close/reopen and restores trigger focus.');
}
try{
  for(const width of [320,393,1440]) await layout(width);
  await publishFlow('native');
  await publishFlow('bridge');
  if(!process.env.BASELINE) await improvedOnly();
}finally{await browser.close();}
