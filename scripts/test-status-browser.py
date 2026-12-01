#!/usr/bin/env python3
"""Exercise the status board and needs workflow on a disposable loopback app.

No production URL/database can be supplied. Only fictional family data is used.
"""
from __future__ import annotations
import argparse
import http.cookiejar
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.request
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--artifacts',type=Path)
    args=parser.parse_args()
    if args.artifacts:args.artifacts.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='fh-status-test-') as tmp:
        work=Path(tmp)
        subprocess.run(['go','build','-ldflags','-X main.buildCommit=demo','-o',str(work/'app'),'.'],cwd=ROOT,check=True)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}';password=secrets.token_urlsafe(32)
        env=dict(os.environ,APP_URL=origin,APP_PASSWORD=password,DATA_DIR=str(work/'data'),HA_URL='',HA_TOKEN='',HA_CALENDARS='',TZ='Europe/Copenhagen')
        with (work/'server.log').open('w+') as log:
            server=subprocess.Popen([str(work/'app'),'-listen',f'127.0.0.1:{port}'],cwd=ROOT,env=env,stdout=log,stderr=log)
            try:
                for _ in range(150):
                    if server.poll() is not None:raise RuntimeError('Isolated server exited')
                    try:urllib.request.urlopen(origin+'/healthz',timeout=1).close();break
                    except OSError:time.sleep(.1)
                else:raise RuntimeError('Startup timeout')
                client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()));csrf=''
                def api(path,body=None,method=None):
                    assert path.startswith('/api/')
                    req=urllib.request.Request(origin+path,data=None if body is None else json.dumps(body).encode(),method=method or ('GET' if body is None else 'POST'),headers={'Content-Type':'application/json','X-CSRF-Token':csrf})
                    with client.open(req,timeout=15) as response:return json.load(response)
                csrf=api('/api/login',{'password':password})['csrf']
                people=[api('/api/people',{'name':name,'color':color,'position':i}) for i,(name,color) in enumerate([('Maja','#8158b1'),('Noah','#2086b5')])]
                today=datetime.now(ZoneInfo('Europe/Copenhagen')).date();prior=(today-timedelta(days=2)).isoformat()
                api('/api/tasks',{'title':'Pakke skoletaske','assigned_to':people[0]['id'],'due_date':today.isoformat(),'repeat_rule':'daily','followup_policy':'routine'})
                api('/api/tasks',{'title':'D\u00e6kke bord','assigned_to':people[1]['id'],'due_date':today.isoformat(),'repeat_rule':'daily','followup_policy':'date'})
                old=api('/api/tasks',{'title':'Gammel daglig opvask','assigned_to':people[0]['id'],'due_date':today.isoformat(),'repeat_rule':'daily','followup_policy':'routine'})
                api('/api/tasks',{'title':'Folde vasket\u00f8j','assigned_to':people[0]['id'],'due_date':prior,'repeat_rule':'none','followup_policy':'carry'})
                api('/api/followup/settings',{'from':prior,'red_after':2},'PUT')
                for person in people:
                    api('/api/events',{'title':'Demo '+person['name'],'person_id':person['id'],'kind':'aftale','start_at':today.isoformat()+'T16:00:00+01:00','end_at':today.isoformat()+'T17:00:00+01:00'})
                with sync_playwright() as pw:
                    options={'executable_path':os.environ['FH_TEST_BROWSER']} if os.environ.get('FH_TEST_BROWSER') else {}
                    browser=pw.chromium.launch(**options);errors=[];requests=[]
                    context=browser.new_context(viewport={'width':1280,'height':1000},locale='da-DK',timezone_id='Europe/Copenhagen')
                    page=context.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:requests.append(r.url))
                    page.goto(origin);page.locator('#password').fill(password);page.locator('#loginForm button').click()
                    expect(page.locator('#calendar .event-card')).to_have_count(2)
                    expect(page.locator('#statisticsPage')).not_to_be_visible()
                    expect(page.locator('#homeStatus,#tasksStatus')).to_have_count(0)
                    expect(page.locator('#peopleFilters .status-filter-count').first).to_have_text('4')
                    assert page.evaluate("document.querySelector('#calendar').getBoundingClientRect().top-document.querySelector('#peopleFilters').getBoundingClientRect().bottom < 30"),'A panel still displaces the calendar'
                    assert page.evaluate("Array.from(document.querySelectorAll('#peopleFilters .chip')).every(b=>b.getBoundingClientRect().height<=44)"),'Count enlarged filter buttons'
                    for theme in ['light','dark']:
                        page.evaluate('(theme)=>document.documentElement.setAttribute("data-theme",theme)',theme)
                        colors=page.locator('#calendar .event-card').evaluate_all('(cards)=>cards.map(c=>getComputedStyle(c).backgroundColor)')
                        assert colors[0]!=colors[1],'Person backgrounds lost in '+theme+' mode'
                        assert page.locator('#calendar .event-card').filter(has_text='Demo Maja').evaluate('(c)=>getComputedStyle(c,"::before").backgroundColor')=='rgb(129, 88, 177)'
                        if args.artifacts:page.screenshot(path=str(args.artifacts/('compact-home-'+theme+'.png')),full_page=True)
                    page.locator('[data-page="statistik"]').click()
                    expect(page.locator('#statisticsStatus')).to_be_visible()
                    expect(page.locator('#statisticsStatus .status-person-summary')).to_have_count(0)
                    expect(page.locator('#statisticsStatus [data-status-bucket="open"] strong')).to_have_text('4')
                    expect(page.locator('#statisticsStatus [data-status-bucket="overdue"] strong')).to_have_text('1')
                    chip=page.locator('#statisticsPeopleFilters [data-person-id="'+people[0]['id']+'"]')
                    expect(chip.locator('.status-filter-count')).to_contain_text('3')
                    page.locator('[data-page="indstillinger"]').click();expect(page.locator('#needAddBtn')).to_be_visible();page.locator('#needAddBtn').click()
                    form=page.locator('#needEditor');form.locator('[name="title"]').fill('T\u00f8mme opvaskemaskinen')
                    for p in people:form.locator('[name="members"][value="'+p['id']+'"]').check()
                    form.locator('[name="starter"]').select_option(people[0]['id'])
                    form.locator('[name="deadline_hours"]').fill('12')
                    form.locator('details summary').click();form.locator('[name="replacement"][value="'+old['id']+'"]').check()
                    form.get_by_role('button',name='Vis forslag').click()
                    expect(page.locator('.need-preview tbody tr')).to_have_count(4)
                    expect(page.locator('#modalBody')).to_contain_text('Gammel daglig opvask')
                    assert len(api('/api/followup')['status_board']['needs']['series'])==0,'Preview persisted a series'
                    page.locator('#needApprove').click();expect(page.locator('#modal')).not_to_be_visible()
                    expect(page.locator('#needsAdminStatus')).to_contain_text('gemt')
                    page.locator('[data-page="statistik"]').click()
                    expect(page.locator('#statisticsStatus [data-status-bucket="open"] strong')).to_have_text('3')
                    idle=page.locator('#statisticsStatus .need-idle').filter(has_text='opvaskemaskinen')
                    expect(idle).to_contain_text('Afventer behov')
                    idle.get_by_role('button',name='Tjekket').click();expect(idle).to_contain_text('Tjekket i dag')
                    assert api('/api/followup')['status_board']['totals']['done']==0,'No-need check counted as completed work'
                    idle.get_by_role('button',name='Der er behov').click()
                    expect(page.locator('#statisticsStatus [data-status-bucket="open"] strong')).to_have_text('4')
                    expect(page.locator('#statisticsStatus .need-idle')).to_have_count(0)
                    page.locator('#statisticsStatus [data-status-bucket="open"]').click()
                    item=page.locator('#statisticsStatus [data-kind="need"]');expect(item).to_contain_text('Maja')
                    item.get_by_role('button',name='Bed om hj\u00e6lp').click();expect(item).to_contain_text('Hj\u00e6lp \u00f8nskes')
                    if args.artifacts:page.locator('#statisticsStatus').screenshot(path=str(args.artifacts/'status-board.png'))
                    item.get_by_role('button',name='Udf\u00f8rt',exact=True).click()
                    expect(page.locator('#statisticsStatus [data-status-bucket="open"] strong')).to_have_text('3')
                    expect(page.locator('#statisticsStatus [data-status-bucket="done"] strong')).to_have_text('1')
                    expect(page.locator('#statisticsStatus .need-idle')).to_have_count(1)
                    # Selecting a person changes counts, not data. Old residual ownership is preserved.
                    chip.click();expect(page.locator('#statisticsStatus [data-status-bucket="open"] strong')).to_have_text('2')
                    page.locator('#statisticsPeopleFilters [data-person-id=""]').click()
                    # Task-only board refresh has no calendar requests.
                    before=len([x for x in requests if '/api/state?' in x])
                    with page.expect_response(lambda response: '/api/followup' in response.url and response.request.method=='GET'):
                        page.locator('#statisticsStatus').get_by_role('button',name='Opdat\u00e9r',exact=True).click()
                    expect(page.locator('#statisticsStatus [data-status-bucket="open"] strong')).to_have_text('3')
                    assert len([x for x in requests if '/api/state?' in x])==before,'Status refresh fetched calendars'
                    # Paired devices do not inherit needs permission from today-completion.
                    device=api('/api/tablets',{'name':'Demotablet','can_complete':True})
                    display_context=browser.new_context(viewport={'width':1024,'height':1000},locale='da-DK',timezone_id='Europe/Copenhagen')
                    display=display_context.new_page();display.on('pageerror',lambda e:errors.append(str(e)))
                    display.goto(origin+'/tablet');display.locator('#tabletCode').fill(device['pair_code']);display.locator('#tabletPairForm button').click()
                    expect(display.locator('#tabletDayPage')).to_be_visible()
                    expect(display.locator('#tabletStatus')).not_to_be_visible()
                    expect(display.locator('#tabletFilters .dot')).to_have_count(2)
                    assert display.locator('#tabletFilters .dot').first.evaluate('(e)=>getComputedStyle(e).backgroundColor')=='rgb(129, 88, 177)'
                    if args.artifacts:display.screenshot(path=str(args.artifacts/'compact-tablet-day.png'),full_page=True)
                    display.locator('#tabletPageLink').click()
                    expect(display.locator('#tabletStatus')).to_be_visible()
                    expect(display.locator('#tabletDayPage')).not_to_be_visible()
                    expect(display.locator('#tabletPageTitle')).to_have_text('Statistik')
                    display.reload();expect(display.locator('#tabletStatus')).to_be_visible()
                    display.locator('#tabletPageLink').click();expect(display.locator('#tabletDayPage')).to_be_visible()
                    display.locator('#tabletPageLink').click();expect(display.locator('#tabletStatus')).to_be_visible()
                    expect(display.locator('#tabletStatus .need-idle').get_by_role('button',name='Der er behov')).to_be_disabled()
                    expect(display.locator('#tabletBuild')).to_contain_text('Build demo')
                    # A different contact timestamp is not a reason to rebuild identical cards.
                    display.locator('#tabletStatus [data-status-bucket="open"]').click()
                    display.evaluate("window.__keptStatusCard=document.querySelector('#tabletStatus .status-work-item'); window.__keptStatusIdle=document.querySelector('#tabletStatus .need-idle')")
                    def change_contact(route):
                        response=route.fetch()
                        data=response.json();data['device']['last_seen']='2099-01-01T00:00:00Z'
                        route.fulfill(response=response,json=data)
                    display.route('**/api/tablet/status',change_contact)
                    with display.expect_response(lambda response: response.url.endswith('/api/tablet/status')):
                        display.locator('#tabletStatus').get_by_role('button',name='Opdat\u00e9r',exact=True).click()
                    expect(display.locator('#tabletConnection')).to_have_text('Online')
                    assert display.evaluate("window.__keptStatusCard===document.querySelector('#tabletStatus .status-work-item') && window.__keptStatusIdle===document.querySelector('#tabletStatus .need-idle')"),'Unchanged status rebuilt its cards'
                    display.unroute('**/api/tablet/status',change_contact)
                    config=next(d for d in api('/api/tablets')['devices'] if d['id']==device['id'])
                    api('/api/tablets/'+device['id'],{'name':config['name'],'can_complete':config['can_complete'],'can_followup':config['can_followup'],'can_needs':True,'person_filter':config['person_filter'],'display':config['display']},'PUT')
                    display.locator('#tabletStatus').get_by_role('button',name='Opdat\u00e9r',exact=True).click()
                    idle=display.locator('#tabletStatus .need-idle');expect(idle.get_by_role('button',name='Der er behov')).to_be_enabled();idle.get_by_role('button',name='Der er behov').click()
                    expect(display.locator('#tabletStatus [data-status-bucket="open"] strong')).to_have_text('4')
                    display.locator('#tabletStatus [data-status-bucket="open"]').click()
                    item=display.locator('#tabletStatus [data-kind="need"]');expect(item.get_by_role('button',name='Udf\u00f8rt',exact=True)).to_be_enabled()
                    expect(item.get_by_role('button',name='Vurder',exact=True)).to_have_count(0)
                    if args.artifacts:display.screenshot(path=str(args.artifacts/'status-tablet.png'),full_page=True)
                    item.get_by_role('button',name='Udf\u00f8rt',exact=True).click()
                    expect(display.locator('#tabletStatus [data-status-bucket="open"] strong')).to_have_text('3')
                    assert len(api('/api/followup')['status_board']['needs']['occurrences'])==2
                    display_context.set_offline(True)
                    display.locator('#tabletStatus').get_by_role('button',name='Opdat\u00e9r',exact=True).click()
                    expect(display.locator('#tabletFilters .status-filter-count').first).to_have_text('?')
                    expect(display.locator('#tabletFilters .status-filter-count small')).to_have_count(0)
                    expect(display.locator('#tabletFilters .status-filter-count.overdue')).to_have_count(0)
                    expect(display.locator('#tabletFilters [data-person-id=""]')).to_have_attribute('title','Alle \u00b7 Status ukendt \u2013 visningen skal opdateres')
                    expect(display.locator('#tabletStatus .need-idle').get_by_role('button',name='Der er behov')).to_be_disabled()
                    display.locator('#tabletFilters [data-person-id="'+people[0]['id']+'"]').click()
                    expect(display.locator('#tabletFilters .status-filter-count').first).to_have_text('?')
                    expect(display.locator('#tabletFilters .status-filter-count small')).to_have_count(0)
                    expect(display.locator('#tabletFilters .status-filter-count.overdue')).to_have_count(0)
                    expect(display.locator('#tabletFilters [data-person-id=""]')).to_have_attribute('title','Alle \u00b7 Status ukendt \u2013 visningen skal opdateres')
                    expect(display.locator('#tabletStatus .need-idle').get_by_role('button',name='Der er behov')).to_be_disabled()
                    display.locator('#tabletFilters [data-person-id=""]').click()
                    display_context.set_offline(False);display.locator('#tabletStatus').get_by_role('button',name='Opdat\u00e9r',exact=True).click()
                    expect(display.locator('#tabletStatus .need-idle').get_by_role('button',name='Der er behov')).to_be_enabled()
                    page.set_viewport_size({'width':390,'height':844});page.locator('#statisticsStatus [data-status-bucket="open"]').click()
                    assert page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'),'Horizontal phone overflow'
                    if args.artifacts:page.screenshot(path=str(args.artifacts/'status-phone.png'),full_page=True)
                    page.locator('[data-page="kalender"]').click()
                    expect(page.locator('#statisticsPage')).not_to_be_visible();expect(page.locator('#calendar')).to_be_visible()
                    assert page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'),'Compact phone overflow'
                    if args.artifacts:page.screenshot(path=str(args.artifacts/'compact-phone-day.png'),full_page=True)
                    page.locator('[data-page="opgaver"]').click();expect(page.locator('#tasksPage')).to_be_visible()
                    expect(page.locator('#tasksPage .status-board')).to_have_count(0)
                    page.locator('[data-page="statistik"]').click();page.reload()
                    expect(page.locator('#statisticsStatus')).to_be_visible()
                    page.locator('[data-page="indstillinger"]').click();expect(page.locator('#buildVersion')).to_contain_text('Build demo')
                    row=page.locator('#needsAdminList .need-admin-row').filter(has_text='opvaskemaskinen');row.get_by_role('button',name='Historik',exact=True).click()
                    expect(page.locator('#needHistory')).to_contain_text('Tjekket uden behov');expect(page.locator('#needHistory')).to_contain_text('Udf\u00f8rt')
                    page.locator('#closeModal').click();page.locator('#logoutBtn').click();expect(page.locator('#login')).to_be_visible();expect(page.locator('#statisticsStatus')).not_to_be_visible()
                    assert not errors,'JavaScript errors: '+str(errors)
                    browser.close()
                print('Status/needs browser checks passed: real setup/preview/retirement, counters, activation, check, complete, permissions, task-only refresh, offline, footer, phone and logout. Fictional data only.')
            finally:
                server.terminate()
                try:server.wait(timeout=10)
                except subprocess.TimeoutExpired:server.kill();server.wait()

if __name__=='__main__':main()
