/* From the repository root:
 *   npm run build
 *   npm install --prefix /tmp/vision-shorts-smoke --no-audit --no-fund @sparticuz/chromium playwright-core
 *   cp scripts/smoke/shorts-pagination.mjs /tmp/vision-shorts-smoke/
 *   node /tmp/vision-shorts-smoke/shorts-pagination.mjs dist
 *
 * The built UI is tested against deterministic Hive RPC fixtures.
 * Set BASELINE=1 with a pre-fix build to reproduce the regressions.
 */
import assert from 'node:assert/strict';
import {existsSync,statSync} from 'node:fs';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';
import packaged from '@sparticuz/chromium';
const origin = 'http://vision.test';
const dist = resolve(process.argv[2] || 'dist');
const browser = await chromium.launch({executablePath:await packaged.executablePath(),args:packaged.args});
const created = (n) => new Date(Date.now()-n*60_000).toISOString().replace(/\.\d{3}Z$/, '');
const empty=(i)=>({author:'peak.snaps',permlink:'snap-container-'+i,created:created(i),children:0,title:'Snaps '+i});
const marked=(i)=>({...empty(i),children:1});
const reply=(i)=>({author:'reader'+i,permlink:'fixture-snap-'+i,parent_author:'peak.snaps',parent_permlink:'snap-container-'+i,depth:1,body:'Visible older snap fixture '+i,created:created(i)});
async function open(viewport, accounts, replies) {
  const context=await browser.newContext({viewport,locale:'en-US'});
  const log={accounts:[],replies:[],errors:[]};
  const rpc=({id,method,params})=>{
    let result=[];
    if (method==='bridge.get_account_posts'&&params.account==='peak.snaps') { log.accounts.push(params.start_permlink||''); result=accounts(params); }
    if (method==='condenser_api.get_content_replies'&&params?.[0]==='peak.snaps') { const idx=Number(params[1].slice('snap-container-'.length));log.replies.push(idx);result=replies(idx); }
    return {jsonrpc:'2.0',id:id??1,result};
  };
  await context.route(/.*/,async route=>{
    const req=route.request();
    if(req.url().startsWith(origin+'/')){
      const filename=resolve(dist,'.'+new URL(req.url()).pathname);
      const file=filename.startsWith(dist+'/')&&existsSync(filename)&&statSync(filename).isFile()?filename:dist+'/index.html';
      return route.fulfill({path:file});
    }
    const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(req.resourceType()==='image')return route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'});
    let q;try{q=req.postDataJSON();}catch{}
    return route.fulfill({headers,json:q?Array.isArray(q)?q.map(rpc):rpc(q):[]});
  });
  const page=await context.newPage();
  page.on('pageerror',e=>log.errors.push(e.message));
  await page.goto(origin+'/shorts');
  return {page,context,log};
}
try {
  const narrow=await open({width:390,height:780},()=>[empty(1),empty(2),marked(3)],(n)=>n===3?[reply(n)]:[]);
  await narrow.page.getByText(process.env.BASELINE?'No snaps found':'Visible older snap fixture 3',{exact:true}).waitFor({timeout:5000});
  if(process.env.BASELINE) assert.equal(narrow.log.replies.filter(n=>n===3).length,0);
  else assert.equal(narrow.log.replies.filter(n=>n===3).length,1);
  assert.deepEqual(narrow.log.errors,[]);
  console.log('390px: empty new containers',narrow.log);
  await narrow.context.close();
  const tall=await open({width:1366,height:3800}, (p)=>{
    const start=p.start_permlink?Number(p.start_permlink.slice('snap-container-'.length)):1;
    return Array.from({length:10},(_,i)=>marked(start+i));
  },(n)=>[reply(n)]);
  await tall.page.getByText('Visible older snap fixture 1',{exact:true}).waitFor({timeout:5000});
  await tall.page.waitForTimeout(550);
  const first=tall.log.replies.length;
  await tall.page.waitForTimeout(700);
  console.log('3800px: automatic replies before/after pause',first,tall.log.replies.length,tall.log);
  if(!process.env.BASELINE) {
    assert.equal(tall.log.replies.length,first,'No continuing background requests with sentinel continuously visible');
    assert.ok(first<=8,'Bound the automatic requests without user engagement');
    const older=tall.page.getByRole('button',{name:/load older/i});
    await older.waitFor({state:'visible',timeout:3000});
    await older.click();
    await tall.page.getByText('Visible older snap fixture '+(first+1),{exact:true}).waitFor({timeout:3000});
  } else assert.ok(first>4,'Baseline chains multiple container fetches with no user interaction');
  assert.deepEqual(tall.log.errors,[]);
  await tall.context.close();
  if(!process.env.BASELINE){
    const stalled=await open({width:390,height:780},()=>[empty(1),empty(2),empty(3),empty(4),empty(5),empty(6),empty(7),empty(8),empty(9),empty(10)],()=>[]);
    const older=stalled.page.getByRole('button',{name:/load older/i});
    const end=stalled.page.getByText(/you.re up to date/i);
    await older.or(end).first().waitFor({timeout:5000});
    for(let i=0;i<8&&!await end.isVisible();i++){
      await older.click({timeout:3000});
      await older.or(end).first().waitFor({timeout:3000});
    }
    await end.waitFor({timeout:3000});
    const requests=stalled.log.accounts.length;
    await stalled.page.waitForTimeout(500);
    assert.equal(stalled.log.accounts.length,requests);
    assert.equal(stalled.log.accounts.filter(c=>c==='snap-container-10').length,1);
    assert.deepEqual(stalled.log.errors,[]);
    console.log('Repeated cursor stops',stalled.log);
    await stalled.context.close();
    let attempts=0;
    const recover=await open({width:390,height:780},()=>[empty(1),marked(2)],(n)=>n===2&&++attempts>1?[reply(n)]:[]);
    const retry=recover.page.getByRole('button',{name:'Retry',exact:true});
    await retry.waitFor({state:'visible',timeout:5000});
    await recover.page.waitForTimeout(500);
    assert.equal(attempts,1,'A failed request must not retry automatically');
    await retry.click();
    await recover.page.getByText('Visible older snap fixture 2',{exact:true}).waitFor({timeout:5000});
    assert.equal(attempts,2);
    assert.deepEqual(recover.log.errors,[]);
    console.log('A failed reply request is retryable',recover.log);
    await recover.context.close();
  }
} finally { await browser.close(); }
