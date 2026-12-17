# From repository root: npm run build && npm run preview
# With Python Playwright installed separately and a Chromium executable:
# VISION_SMOKE_BASE=http://127.0.0.1:3000 VISION_CHROMIUM=/path/to/chromium python scripts/smoke/voting-power-avatar.py
"""Mock browser smoke test: no external requests, wallet prompts, or transactions."""
import json
import os
import re
from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get('VISION_SMOKE_BASE', 'http://127.0.0.1:7179')

class App:
    def __init__(self, browser, width, user='alice', hold_alice=False, locale='en'):
        self.page = p = browser.new_page(viewport={'width': width, 'height': 840})
        self.width = width
        self.calls = []
        self.errors = []
        self.hold_alice = hold_alice
        self.deferred = None
        self.mana = {'alice': 73_000_000, 'bob': 12_000_000, 'zero': 0}
        p.on('pageerror', lambda error: self.errors.append(str(error)))
        p.route('**/*', self.route)
        p.add_init_script(f"""(()=>{{
          const user={json.dumps(user)};
          if (user) localStorage.setItem('hive_keychain_user', JSON.stringify({{username:user,avatar:'',hasKeychain:true,votingPower:100}}));
          localStorage.setItem('nebulosa_ui_locale', {json.dumps(locale)});
          window.hive_keychain={{requestSignBuffer:(...args)=>args.at(-1)({{success:true}})}};
        }})()""")
        p.set_default_timeout(9000)
        p.goto(BASE+'/discover')

    def route(self, route):
        r = route.request
        if r.url.startswith(BASE+'/'): return route.continue_()
        cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST,GET,OPTIONS'}
        if r.resource_type == 'image':
            return route.fulfill(status=200,content_type='image/svg+xml',body='<svg xmlns="http://www.w3.org/2000/svg" width="42" height="42"><circle cx="21" cy="21" r="20" fill="#294673"/></svg>')
        if r.method == 'OPTIONS': return route.fulfill(status=200,headers=cors)
        if r.method != 'POST': return route.abort()
        request = r.post_data_json
        params = request.get('params', {})
        method = request.get('method')
        result = []
        if method == 'condenser_api.get_accounts':
            names = params[0]
            self.calls += names
            for name in names:
                if name not in self.mana: continue
                from time import time
                result.append({
                    'name': name, 'id': 42, 'created': '2025-04-21T12:00:00', 'last_vote_time':'2025-12-01T00:00:00',
                    'reputation':'10808512401', 'voting_power':10000, 'voting_manabar':{'current_mana':self.mana[name], 'last_update_time':int(time())},
                    'vesting_shares':'100.000000 VESTS', 'received_vesting_shares':'0.000000 VESTS', 'delegated_vesting_shares':'0.000000 VESTS',
                    'next_vesting_withdrawal':'1969-12-31T23:59:59'
                })
            if self.hold_alice and names == ['alice'] and not self.deferred:
                self.deferred = (route, request, result, cors)
                return
        elif method == 'bridge.get_profile':
            result = {'metadata': {'profile': {'name': params['account'].title()+' Fixture'}}, 'stats': {}}
        route.fulfill(status=200,json={'jsonrpc':'2.0','id':request.get('id',1),'result':result},headers=cors)

    def entry(self):
        return self.page.locator('#user-avatar-btn') if self.width >= 768 else self.page.get_by_role('button',name='Menu',exact=True)

    def opened(self):
        self.entry().click()
        return self.page.locator('#user-menu-dropdown' if self.width >= 768 else '#mobile-menu-sheet')

    def check_closed_ring(self, label):
        expect(self.entry().locator('span[data-voting-power]')).to_have_attribute('title',label)
        attribut = 'aria-label' if self.width >= 768 else 'aria-description'
        expect(self.entry()).to_have_attribute(attribut,re.compile(re.escape(label)))

    def end(self):
        assert not self.errors,self.errors
        self.page.close()

def layout(browser,width):
    a=App(browser,width)
    p=a.page
    a.check_closed_ring('Voting power: 73%')
    menu=a.opened()
    expect(menu.get_by_text('Voting power: 73%',exact=True)).to_be_visible()
    expect(menu.locator('[data-voting-power]')).to_be_visible()
    assert menu.evaluate('e => e.scrollWidth <= e.clientWidth')
    assert p.evaluate('document.documentElement.scrollWidth')==width
    menu.get_by_role('button',name=re.compile(r'@alice .*Voting power')).click()
    expect(p).to_have_url(re.compile(r'/profile/@alice'))
    expect(p.locator('#profile-page-container').get_by_role('img',name='Voting power: 73%')).to_be_visible()
    assert p.evaluate('document.documentElement.scrollWidth')==width
    p.goto(BASE+'/profile/@bob')
    expect(p.get_by_role('heading',name='Bob Fixture')).to_be_visible()
    expect(p.locator('#profile-page-container [data-voting-power]')).to_have_count(0)
    a.end()
    print('Desktop/mobile menu and owned vs public profile ring PASS',width,flush=True)

def states(browser):
    for user, label, power in [('zero','Voting power: 0%','0'),('unknown','Voting power unavailable','unknown')]:
        a=App(browser,320,user)
        if user=='unknown': a.page.wait_for_timeout(400)
        a.check_closed_ring(label)
        expect(a.entry().locator('[data-voting-power]')).to_have_attribute('data-voting-power',power)
        expect(a.opened().get_by_text(label,exact=True)).to_be_visible()
        a.end()
    print('Verified 0% differs from no account data; legacy session fake 100 ignored',flush=True)

def freshness(browser):
    a=App(browser,1280)
    p=a.page
    a.check_closed_ring('Voting power: 73%')
    initial_count=a.calls.count('alice')
    a.mana['alice']=61_000_000
    p.evaluate("window.dispatchEvent(new CustomEvent('nebulosa:vote-published',{detail:'alice'}));window.dispatchEvent(new CustomEvent('nebulosa:vote-published',{detail:'alice'}));")
    a.check_closed_ring('Voting power: 61%')
    assert a.calls.count('alice')==initial_count+1, a.calls
    initial_count=a.calls.count('alice')
    p.evaluate("Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));")
    p.evaluate("window.dispatchEvent(new CustomEvent('nebulosa:vote-published',{detail:'alice'}));")
    p.wait_for_timeout(3800)
    assert a.calls.count('alice')==initial_count,a.calls
    a.mana['alice']=52_000_000
    p.evaluate("Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));")
    a.check_closed_ring('Voting power: 52%')
    a.end()
    print('Verified one refresh after nearby successful vote events; no hidden-tab request; refresh on visibility',flush=True)

def switches(browser):
    a=App(browser,1280,hold_alice=True)
    p=a.page
    a.check_closed_ring('Voting power unavailable')
    p.wait_for_timeout(150)
    assert a.deferred,'expected waiting RPC'
    a.opened().get_by_role('button',name='Disconnect account').click()
    p.locator('#keychain-login-btn').click()
    p.locator('#login-hive-username').fill('bob')
    p.locator('form').filter(has=p.locator('#login-hive-username')).locator('button[type=submit]').click()
    a.check_closed_ring('Voting power: 12%')
    r,d,result,cors=a.deferred
    r.fulfill(status=200,json={'jsonrpc':'2.0','id':d.get('id',1),'result':result},headers=cors)
    p.wait_for_timeout(260)
    a.check_closed_ring('Voting power: 12%')
    expect(a.entry()).to_have_attribute('aria-label',re.compile(r'@bob'))
    a.end()
    print('Delayed response from disconnected user cannot overwrite new identity',flush=True)

if __name__=='__main__':
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('VISION_CHROMIUM','/tmp/chromium'),args=['--disable-dev-shm-usage'])
        for w in [320,393,1280]: layout(b,w)
        states(b)
        pt=App(b,320,locale='pt')
        pt.check_closed_ring('Poder de voto: 73%')
        expect(pt.opened().get_by_text('Poder de voto: 73%',exact=True)).to_be_visible()
        pt.end()
        print('Brazilian Portuguese label and visible percentage PASS',flush=True)
        freshness(b)
        switches(b)
        b.close()
