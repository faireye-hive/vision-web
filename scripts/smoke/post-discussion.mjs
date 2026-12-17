/* From the repository root:
 *   npm run build
 *   npm install --prefix /tmp/vision-comment-smoke --no-audit --no-fund @sparticuz/chromium playwright-core
 *   cp scripts/smoke/post-discussion.mjs /tmp/vision-comment-smoke/
 *   node /tmp/vision-comment-smoke/post-discussion.mjs dist
 * Set BASELINE=1 for the known-broken build. No network or Keychain broadcasts.
 */
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import packaged from '@sparticuz/chromium';

const origin = 'http://vision.test';
const dist = resolve(process.argv[2] || 'dist');
const author = 'fixture-writer';
const poster = 'fixture-reader';
const permlink = 'discussion-fixture';
const rootKey = `${author}/${permlink}`;
const creation = '2026-12-17T00:22:00';
const account = name => ({ name, reputation: '0', posting_json_metadata: '{}', json_metadata: '{}', vesting_shares: '0.000000 VESTS', balance: '0.000 HIVE', hbd_balance: '0.000 HBD' });
const post = {
  author, permlink, created: creation, title: 'Discussion fixture article',
  body: 'Article body to exercise the comment composer. '.repeat(12),
  category: 'hive', json_metadata: {}, active_votes: [], parent_author: '',
  children: 0, depth: 0, payout: 0, pending_payout_value: '0.000 HBD',
};
const comment = (name, id, body, parent = post, extras = {}) => ({
  ...post, author: name, permlink: id, title: '', body, children: 0,
  depth: parent.depth + 1, parent_author: parent.author, parent_permlink: parent.permlink,
  root_author: author, root_permlink: permlink, ...extras,
});
const replyText = 'Visible after posting, while Hive is still catching up.';
const aliasedText = 'Comment located by its parent, not the stale index.';
const nestedText = 'Nested comment in the same thread.';
const unrelatedText = 'Unrelated comment must never appear.';
const browser = await chromium.launch({executablePath: await packaged.executablePath(), args: packaged.args});
const errors = [];
try {
  for (const width of process.env.BASELINE ? [390] : [390, 1366]) {
    const ctx = await browser.newContext({viewport:{width,height:900},locale:'en-US'});
    let sent = null;
    let indexed = false;
    let brokenIndex = false;
    let rejectNext = false;
    const requests = [];
    const positiveRoot = () => ({...post, children: brokenIndex ? 2 : sent || process.env.BASELINE ? 1 : 0, replies: brokenIndex ? ['fixture-reader/stale-key'] : indexed && sent ? [`${sent.author}/${sent.permlink}`] : []});
    const linked = comment('other-writer','missing-index',aliasedText,post,{children:1,replies:['unrelated/not-in-fetched-discussion']});
    const child = comment(poster,'missing-nested-index',nestedText,linked);
    const unrelated = comment('wrong-writer','wrong-key',unrelatedText,{...post,permlink:'other-article'});
    const replyObject = () => sent ? comment(sent.author,sent.permlink,sent.body) : null;
    await ctx.exposeBinding('fixtureKeychainPost', (_source, data) => {
      if (rejectNext) return {success:false,message:'Mock Keychain refused the request'};
      sent = data;
      return {success:true,result:{id:'fixture-transaction',block_num:4321}};
    });
    await ctx.addInitScript(name => {
      localStorage.setItem('hive_keychain_user',JSON.stringify({username:sessionStorage.getItem('fixture-session-account') || name,avatar:'',hasKeychain:true}));
      window.hive_keychain = {
        requestPost(username, _title, body, parentPermlink, parentAuthor, _metadata, permlink, _commentOptions, callback) {
          window.fixtureKeychainPost({author:username,body,parentPermlink,parentAuthor,permlink}).then(callback);
        },
        requestEncodeMessage(_username,_receiver,_text,_key,callback) {
          callback({success:true,result:'#'+'A'.repeat(90)});
        }
      };
    },poster);
    const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
    const rpc = ({id,method,params}) => {
      let result=[];
      const root = positiveRoot();
      const visible = indexed && sent ? replyObject() : null;
      const isChild = !!sent && (params?.permlink === sent.permlink || params?.[1] === sent.permlink);
      switch(method) {
        case 'condenser_api.get_accounts': result=(params?.[0]||[]).map(account); break;
        case 'bridge.get_profile': result={name:params?.account,metadata:{profile:{}},stats:{followers:0,following:0}}; break;
        case 'bridge.get_post':
        case 'condenser_api.get_content':
          result=isChild ? visible || {id:0,author:'',permlink:''} : root; break;
        case 'bridge.get_discussion':
          requests.push(method);
          result=brokenIndex ? {[rootKey]:root,'old-index-for-parent':linked,'old-index-for-nested':child,'duplicate-index':linked,'external-fixture-key':unrelated}
            : {[rootKey]:root,...visible?{[`${visible.author}/${visible.permlink}`]:visible}:{}};
          break;
        case 'condenser_api.get_content_replies':
          requests.push(method);
          result=brokenIndex ? (params?.[1]===linked.permlink?[child]:params?.[1]===permlink?[linked]:[]) : visible?[visible]:[];
          break;
        case 'condenser_api.get_dynamic_global_properties': result={head_block_number:100,total_vesting_fund_hive:'1000.000 HIVE',total_vesting_shares:'1000.000000 VESTS'}; break;
      }
      return {jsonrpc:'2.0',id:id??1,result};
    };
    await ctx.route(/.*/,async route=>{
      const req=route.request();
      if(req.url().startsWith(origin+'/')){
        const filename=resolve(dist,'.'+new URL(req.url()).pathname);
        return route.fulfill({path:filename.startsWith(dist+'/')&&existsSync(filename)&&statSync(filename).isFile()?filename:dist+'/index.html'});
      }
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
      if(req.resourceType()==='image')return route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'});
      let q;try{q=req.postDataJSON();}catch{}
      return route.fulfill({headers,json:q?Array.isArray(q)?q.map(rpc):rpc(q):[]});
    });
    const page=await ctx.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    const url=origin+'/post/@'+rootKey;
    const discussions=page.locator('#comments-section');
    const textbox=discussions.getByPlaceholder('Write a reply...', {exact:true}).first();
    const submit=discussions.getByRole('button',{name:'Post Reply',exact:true}).first();
    const commentBody=text=>discussions.getByText(text,{exact:true});
    await page.goto(url);
    await textbox.waitFor({timeout:10000});
    await textbox.fill(replyText);
    await submit.click();
    await page.waitForTimeout(700);
    assert.equal(sent?.body,replyText);
    assert.equal(sent?.parentPermlink,permlink);
    if(process.env.BASELINE){
      assert.equal(await commentBody(replyText).count(),0);
      await page.reload();
      await commentBody('Discussion (1)').waitFor({timeout:6000});
      await commentBody('No comments yet on this post.').waitFor({timeout:6000});
      console.log('Baseline reproduced: Discussion (1) after reload, comment missing,',requests);
      continue;
    }
    await commentBody(replyText).waitFor({timeout:6000});
    await page.reload();
    await commentBody(replyText).waitFor({timeout:6000});
    assert.equal(await commentBody(replyText).count(),1);
    await page.evaluate(()=>sessionStorage.setItem('fixture-session-account','other-fixture'));
    await page.reload();
    await textbox.waitFor({timeout:6000});
    assert.equal(await commentBody(replyText).count(),0,'A pending reply belongs to the account that posted it');
    await page.evaluate(()=>sessionStorage.removeItem('fixture-session-account'));
    await page.reload();
    await commentBody(replyText).waitFor({timeout:6000});
    indexed=true;
    const refresh=discussions.getByRole('button',{name:/refresh comments|reload comments|retry|try again/i}).first();
    const readsBeforeIndex=requests.length;
    await refresh.click({timeout:7000});
    await page.waitForTimeout(600);
    assert.ok(requests.length>readsBeforeIndex);
    assert.equal(await commentBody(replyText).count(),1);
    await page.reload();
    await commentBody(replyText).waitFor({timeout:6000});
    assert.equal(await commentBody(replyText).count(),1);
    rejectNext=true;
    let message;
    page.once('dialog',async d=>{message=d.message();await d.accept()});
    await textbox.fill('A refused reply should not be added.');
    await submit.click();
    await page.waitForTimeout(350);
    if(message!==undefined)assert.match(message,/refused/i);
    assert.equal(await textbox.inputValue(),'A refused reply should not be added.');
    assert.equal(await discussions.locator('.comment-body').getByText('A refused reply should not be added.', {exact:true}).count(),0);
    indexed=false;
    brokenIndex=true;
    await page.reload();
    await commentBody(aliasedText).waitFor({timeout:9000});
    assert.equal(await commentBody(aliasedText).count(),1);
    assert.equal(await commentBody(unrelatedText).count(),0);
    await commentBody(nestedText).waitFor({timeout:500}).catch(async()=>{
      const childToggle=discussions.getByRole('button',{name:/1 repl|view repl|show repl/i}).first();
      await childToggle.click({timeout:5000});
      await commentBody(nestedText).waitFor({timeout:5000});
    });
    rejectNext=false;
    await discussions.getByTitle('Write a reply to this comment').first().click();
    const nestedComposer=discussions.getByPlaceholder('Write your reply to @other-writer...');
    const nestedPosted='A freshly posted nested article reply.';
    await nestedComposer.fill(nestedPosted);
    await discussions.getByRole('button',{name:'Post Reply',exact:true}).last().click();
    await commentBody(nestedPosted).waitFor({timeout:6000});
    assert.equal(sent.parentAuthor,'other-writer');
    assert.equal(sent.parentPermlink,linked.permlink);
    await page.reload();
    await commentBody(aliasedText).waitFor({timeout:6000});
    if (!await commentBody(nestedPosted).isVisible()) {
      await discussions.getByTitle('Show replies').first().click();
    }
    await commentBody(nestedPosted).waitFor({timeout:6000});

    const privateDraft='Unpublished plaintext fixture (do not retain).';
    await textbox.fill(privateDraft);
    await discussions.getByRole('checkbox',{name:/Encode comment/i}).check();
    await discussions.getByLabel('Recipient Hive account').fill(poster);
    await submit.click();
    await page.waitForTimeout(600);
    assert.equal(sent.body,'#'+'A'.repeat(90),'Only ciphertext is given to the posting call');
    assert.equal(await page.evaluate(text=>Object.values(sessionStorage).some(value=>value.includes(text)),privateDraft),false);
    assert.deepEqual(errors,[]);
    console.log('PASS',width,'post/reload, reconciliation, account switch, rejection, partial threads, nested posting and encrypted drafts');
    await ctx.close();
  }
} finally {await browser.close();}
