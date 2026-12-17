# Chromium regression for the built /shorts and /snaps UI (no real RPC or writes).
# Start the production preview with "npm run build && npm run preview".
# Install Python Playwright in a separate environment and set VISION_CHROMIUM
# to its Chromium executable. Then:
# VISION_SMOKE_BASE=http://127.0.0.1:3000 VISION_CHROMIUM=/path/to/chromium python scripts/smoke/shorts-discussion.py
import os, re
from urllib.parse import urlsplit, urlencode
from playwright.sync_api import sync_playwright, expect
BASE = os.getenv('VISION_SMOKE_BASE', 'http://127.0.0.1:7189')
ROOT = '11111111-1111-4111-8111-111111111111'
OTHER = '22222222-2222-4222-8222-222222222222'
JSON_ROOT = {'author': 'alice', 'id': ROOT}
def hive_post(a, p, parent='peak.snaps', parent_permlink='container', children=0, body='Short root fixture', depth=1):
    return dict(author=a,permlink=p,parent_author=parent,parent_permlink=parent_permlink,category='snaps',title='',body=body,created='2025-12-16T12:00:00',depth=depth,children=children,net_rshares=0,is_paidout=False,payout=0,pending_payout_value='0.000 HBD',author_reputation=30,post_id=123,json_metadata='{}',replies=[])
def json_operation(cid, n, a, p, text, parent=None):
    event = dict(app='nebulosa-shorts', version=1, id=p, actor=a, type='snap', root=JSON_ROOT, parent=parent, channel=None, body=text)
    import json
    return dict(id=n, timestamp=f'2025-12-16T12:00:{n:02}Z', custom_id=cid, json=json.dumps(event), required_posting_auths=[a], required_auths=[])
class App:
    def __init__(self,b,w):
        self.p=b.new_page(viewport={'width':w, 'height':800})
        self.sight=False
        self.lag=False
        self.rows={}
        self.calls=[]
        self.errors=[]
        self.p.set_default_timeout(9000)
        self.p.on('pageerror', lambda e:self.errors.append(str(e)))
        self.p.route('**/*',self.route)
        self.p.add_init_script("""localStorage.setItem("hive_keychain_user",JSON.stringify({username:"bob",hasKeychain:true,avatar:"",isDemo:false}));
window.postOps=[];window.snapOps=[];window.deny=false;
window.hive_keychain={
 requestPost(username,title,body,parentPermlink,parentAuthor,metadata,permlink,options,cb){
   window.postOps.push({username,body,parentPermlink,parentAuthor,permlink});
   setTimeout(()=>cb(window.deny? {success:false,error:"Signature declined"}:{success:true}),50);
 },
 requestBroadcast(username,ops,key,cb){
   window.snapOps.push(...ops);setTimeout(()=>cb({success:true}),25);
 },
};""")
    def route(self,r):
        q=r.request
        if q.url.startswith(BASE+'/'): return r.continue_()
        cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST,GET,OPTIONS'}
        if '/operations/custom_json/' in q.url:
            cid=urlsplit(q.url).path.split('/')[-1]
            ops=[] if 'channels' in cid else [json_operation(cid, 1, 'alice', ROOT, 'JSON root fixture'),json_operation(cid,2,'eve',OTHER,'Other branch fixture',JSON_ROOT)]
            return r.fulfill(status=200,json=ops,headers=cors)
        if q.resource_type=='image': return r.fulfill(status=200,body='<svg width="32" height="32" xmlns="http://www.w3.org/2000/svg"><rect width="32" height="32" fill="#3261ad"/></svg>',content_type='image/svg+xml',headers=cors)
        if q.method=='OPTIONS':return r.fulfill(status=200,headers=cors)
        if q.method!='POST':return r.abort()
        d=q.post_data_json
        args=d.get('params',{})
        method=d.get('method')
        result=[]
        first=hive_post('alice','fixture',children=(3 if self.lag else 1))
        reply=hive_post('eve','branch','alice','fixture',body='Other reply fixture',depth=2)
        if method in ('bridge.get_post','condenser_api.get_content'):
            name,link=(args.get('author'),args.get('permlink')) if isinstance(args,dict) else args[:2]
            result=first if (name,link)==('alice','fixture') else reply if (name,link)==('eve','branch') else self.rows.get(f'{name}/{link}') if self.sight else None
        if method=='bridge.get_discussion':
            name,link=args['author'],args['permlink']; self.calls.append((name,link))
            if (name,link)==('alice','fixture'):
                result={'alice/fixture':first,'eve/branch':reply}
            else: result={f'{name}/{link}':self.rows.get(f'{name}/{link}',hive_post(name,link))}
            if self.sight: result.update(self.rows)
        if method in ('condenser_api.get_content_replies','bridge.get_content_replies'):
            name,link=(args.get('author'),args.get('permlink')) if isinstance(args,dict) else args[:2]
            if (name,link)==('alice','fixture'): result=[reply]
            if self.sight: result+= [post for post in self.rows.values() if post['parent_author']==name and post['parent_permlink']==link]
        r.fulfill(status=200,json={'jsonrpc':'2.0','id':d.get('id',1),'result':result},headers=cors)
def thread_test(b,w):
    a=App(b,w);p=a.p
    p.goto(BASE+'/shorts/@alice/fixture')
    expect(p.get_by_text('Other reply fixture',exact=True)).to_be_visible()
    direct=p.get_by_placeholder('Write your reply...')
    p.get_by_text('Add a reply to @alice...').click()
    direct.fill('Local direct reply')
    button=p.get_by_role('button',name='Post Reply',exact=True)
    p.evaluate('window.deny=true'); button.click()
    expect(p.get_by_role('alert').filter(has_text='Signature declined')).to_be_visible()
    expect(direct).to_have_value('Local direct reply')
    expect(p.locator('[data-short-reply]').get_by_text('Local direct reply', exact=True)).to_have_count(0)
    p.evaluate('window.deny=false');button.click()
    expect(p.get_by_text('Local direct reply', exact=True)).to_be_visible()
    direct_op=p.evaluate('window.postOps.at(-1)')
    assert (direct_op['parentAuthor'],direct_op['parentPermlink'])==('alice','fixture')
    direct_permlink=direct_op['permlink']
    parent=p.locator(f'[data-short-reply="bob/{direct_permlink}"]')
    parent.get_by_role('button',name='Reply',exact=True).click()
    nested=p.get_by_label('Reply to @bob',exact=True)
    nested.fill('Local nested reply')
    p.evaluate('window.deny=true');parent.get_by_role('button',name='Send',exact=True).click()
    expect(parent.get_by_role('alert')).to_have_text('Signature declined')
    expect(nested).to_have_value('Local nested reply')
    p.evaluate('window.deny=false');parent.get_by_role('button',name='Send',exact=True).click()
    expect(parent.get_by_text('Local nested reply',exact=True)).to_be_visible()
    nested_op=p.evaluate('window.postOps.at(-1)')
    assert (nested_op['parentAuthor'],nested_op['parentPermlink'])==('bob',direct_permlink), nested_op
    nested_permlink=nested_op['permlink']
    a.rows[f'bob/{direct_permlink}']=hive_post('bob',direct_permlink,'alice','fixture',depth=2,children=1,body=direct_op['body'])
    a.rows[f'bob/{nested_permlink}']=hive_post('bob',nested_permlink,'bob',direct_permlink,depth=3,body=nested_op['body'])
    parent.get_by_role('button',name='View thread',exact=True).click()
    expect(p).to_have_url(re.compile('/shorts/@bob/'+direct_permlink+'$'))
    expect(p.get_by_text('Local nested reply',exact=True)).to_be_visible()
    p.reload()
    expect(p.get_by_text('Local direct reply',exact=True)).to_be_visible()
    expect(p.get_by_text('Local nested reply',exact=True)).to_be_visible()
    p.get_by_role('button',name='Back to parent snap (@alice)',exact=True).click()
    expect(p).to_have_url(re.compile('/shorts/@alice/fixture$'))
    expect(p.get_by_text('Local direct reply', exact=True)).to_be_visible()
    expect(p.get_by_text('Local nested reply',exact=True)).to_be_visible()
    p.reload()
    expect(p.get_by_text('Local direct reply',exact=True)).to_be_visible()
    expect(p.get_by_text('Local nested reply',exact=True)).to_be_visible()
    a.sight=True
    p.get_by_title('Refresh discussion').click()
    expect(parent).to_have_count(1)
    expect(parent.locator(f'[data-short-reply="bob/{nested_permlink}"]')).to_have_count(1)
    assert p.evaluate('document.documentElement.scrollWidth')==w
    assert not a.errors,a.errors
    p.close()
    print('Shorts rejection keeps text; direct and nested under exact permlink survive stale RPC, navigate, and dedup:',w,flush=True)
def json_test(b,w):
    a=App(b,w);p=a.p
    p.goto(BASE+'/snaps?'+urlencode({'snap':'alice/'+ROOT}))
    expect(p.get_by_text('Other branch fixture',exact=True)).to_be_visible()
    p.get_by_role('button',name=re.compile(r'^1\s*Reply$')).first.click()
    direct=p.get_by_label('Reply to @alice',exact=True)
    direct.fill('JSON direct fixture')
    p.get_by_role('button',name='Publish reply',exact=True).click()
    expect(p.locator('p').filter(has_text=re.compile(r'^JSON direct fixture$'))).to_be_visible()
    assert p.evaluate("JSON.parse(window.snapOps.at(-1)[1].json).parent")==JSON_ROOT
    p.get_by_text('JSON direct fixture',exact=True).locator('xpath=ancestor::div[contains(@class,"border-l")][1]').get_by_role('button',name=re.compile(r'^0\s*Reply$')).click()
    nested=p.get_by_label('Reply to @bob',exact=True)
    nested.fill('JSON nested fixture')
    p.get_by_role('button',name='Publish reply',exact=True).click()
    expect(p.locator('p').filter(has_text=re.compile(r'^JSON nested fixture$'))).to_be_visible()
    event=p.evaluate("JSON.parse(window.snapOps.at(-1)[1].json)")
    assert event['parent']['author']=='bob'
    parent_id=event['parent']['id']
    # Wait for the Keychain callback to persist the reply before leaving the page.
    p.wait_for_function("""() => JSON.parse(localStorage.getItem('nebulosa:json-shorts:published:v1:bob') || '[]').some(row => row.event.body === 'JSON nested fixture')""")
    # Loading a focused node from its normal share route counts its own subtree.
    p.goto(BASE+'/snaps?'+urlencode({'snap':'alice/'+ROOT,'focus':'bob/'+parent_id}))
    expect(p.locator('p').filter(has_text=re.compile(r'^JSON nested fixture$'))).to_be_visible()
    expect(p.get_by_text('Other branch fixture',exact=True)).to_have_count(0)
    expect(p.get_by_role('button',name=re.compile(r'^1\s*Reply$')).first).to_be_visible()
    assert not a.errors,a.errors
    p.close()
    print('Snaps separate custom_json direct and nested pending events survive stale index and focused count:',w,flush=True)
if __name__=='__main__':
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('VISION_CHROMIUM','/tmp/chromium'),args=['--disable-dev-shm-usage'])
        for width in [320,1280]:
            thread_test(b,width)
            json_test(b,width)
        b.close()
