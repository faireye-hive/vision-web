/* Run against a production build and a saved public Hive RPC response:
 *   node /tmp/vision-mm-browser/article-markdown.mjs dist /tmp/vision-mm-browser/article-rpc.json
 * From the repository root, optional packages:
 *   npm install --prefix /tmp/vision-mm-browser @sparticuz/chromium playwright-core
 * The fixture is public Hive bridge.get_post JSON (result.author = mypathtofire,
 * result.permlink = introducing-hivequs-v1-1-2) and is not committed here.
 * Set BASELINE=1 to demonstrate the pre-fix rendering. No live writes or embeds.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import packaged from '@sparticuz/chromium';
import { chromium } from 'playwright-core';
const [distPath, dataPath] = process.argv.slice(2);
const dist = resolve(distPath || 'dist');
const source = JSON.parse(readFileSync(dataPath,'utf8')).result;
assert.ok(source?.body?.length>1000);
const root = {...source, children:0, replies:[]};
const postKey = `${root.author}/${root.permlink}`;
const origin='http://vision.test';
const browser=await chromium.launch({executablePath:await packaged.executablePath(), args:packaged.args});
try {
  for(const width of [320, 393, 1366]){
    const context=await browser.newContext({viewport:{width,height:820},locale:'en-US'});
    const errors=[];
    const outbound=[];
    const rpc=({id, method})=>{
      let result=[];
      if(method==='bridge.get_post'||method==='condenser_api.get_content')result=root;
      if(method==='bridge.get_discussion')result={[postKey]:root};
      return {jsonrpc:'2.0',id:id??1,result};
    };
    await context.route(/.*/,async route=>{
      const req=route.request();
      const url=new URL(req.url());
      if(url.origin===origin){
        const candidate=resolve(dist,'.'+url.pathname);
        if(url.pathname.includes('hivequs.iife.js'))outbound.push(req.url());
        const file=candidate.startsWith(dist+'/')&&existsSync(candidate)&&statSync(candidate).isFile()?candidate:dist+'/index.html';
        return route.fulfill({path:file});
      }
      const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'};
      if(req.method()==='OPTIONS')return route.fulfill({headers,status:204});
      if(req.resourceType()==='image')return route.fulfill({headers,status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"/>'});
      let request;try{request=req.postDataJSON();}catch{}
      return route.fulfill({headers,json:request?Array.isArray(request)?request.map(rpc):rpc(request):[]});
    });
    const page=await context.newPage();
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/post/@'+postKey);
    const article=page.locator('#sanitized-post-body');
    await article.waitFor({timeout:10000});
    const observed=await article.evaluate(el=> ({
      headings:[...el.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(node=>[node.tagName,node.textContent]),
      code:[...el.querySelectorAll('pre code')].map(node=>node.textContent),
      lists:[...el.querySelectorAll('ul')].map(list=>list.children.length),
      images:[...el.querySelectorAll('img')].map(node=>node.getAttribute('src')),
      tables:el.querySelectorAll('table').length,
      scripts:el.querySelectorAll('script').length,
      hasHandler:[...el.querySelectorAll('*')].some(node=>node.getAttributeNames().some(name=>name.startsWith('on'))),
      documentWidth:document.documentElement.scrollWidth,
      innerWidth,
    }));
    const hasExample=observed.code.some(value=>value.includes('<script src="/assets/hivequs.iife.js"'));
    const hasWhy=observed.headings.some(([tag,label])=>tag==='H2'&&label.trim()==='Why Hivequs?');
    assert.equal(observed.scripts,0,'Sample code must never become an executable script');
    assert.equal(observed.hasHandler,false);
    assert.deepEqual(outbound,[]);
    assert.deepEqual(errors,[]);
    console.log(width,{hasExample,hasWhy,listSizes:observed.lists.slice(0,8),images:observed.images.length,tables:observed.tables,documentWidth:observed.documentWidth});
    const blossomImages=new Set(observed.images.filter(src=>src&&/blossom/i.test(src)).map(src=>new URL(src).searchParams.get('url')));
    if(process.env.BASELINE) {
      assert.equal(hasExample,false);
      assert.equal(hasWhy,false);
      assert.equal(blossomImages.size,0);
      assert.equal(observed.tables,0);
    } else {
      assert.equal(hasExample,true,'Keep fenced HTML visible as text');
      assert.equal(hasWhy,true,'Render the Setext heading');
      assert.ok(observed.lists[0]>=6,'Do not split the first spaced list');
      assert.equal(blossomImages.size,7);
      for(const src of observed.images.filter(Boolean)){
        const url=new URL(src);
        assert.equal(url.origin,'https://wsrv.nl');
        if(src.includes('blossom')) assert.ok(['blossom.mypathtofire.de','blossom.mptfire.de'].includes(new URL(url.searchParams.get('url')).hostname));
      }
      assert.equal(observed.tables,1);
      assert.equal(observed.documentWidth,observed.innerWidth,'Keep code blocks/tables inside the viewport');
    }
    await context.close();
  }
} finally {await browser.close();}
