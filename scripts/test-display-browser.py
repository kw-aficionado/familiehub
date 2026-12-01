#!/usr/bin/env python3
"""Verify fonts and appointment details against an isolated, disposable Go app.

No existing server URL or data directory can be supplied. The external-calendar
case injects a fictional read-only event into a real state response. Everything
else uses the real API. No real credentials or family data are used.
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
    with tempfile.TemporaryDirectory(prefix='fh-display-test-') as tmp:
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
                    with client.open(req,timeout=10) as r:return json.load(r)
                csrf=api('/api/login',{'password':password})['csrf']
                person=api('/api/people',{'name':'Maja','color':'#8158b1','position':0})
                now=datetime.now(ZoneInfo('Europe/Copenhagen'));start=now.replace(hour=16,minute=0,second=0,microsecond=0);end=start+timedelta(minutes=90)
                saved=api('/api/events',{'title':'Musikundervisning','person_id':person['id'],'kind':'aftale','start_at':start.isoformat(),'end_at':end.isoformat(),'notes':'PRIVATE TEST NOTE - never on the tablet'})
                api('/api/tasks',{'title':'Pakke skoletaske','assigned_to':person['id'],'due_date':now.date().isoformat(),'repeat_rule':'daily'})
                with sync_playwright() as pw:
                    options={'executable_path':os.environ['FH_TEST_BROWSER']} if os.environ.get('FH_TEST_BROWSER') else {}
                    browser=pw.chromium.launch(**options);errors=[];requests=[];responses=[]
                    admin=browser.new_page(viewport={'width':1280,'height':1000},locale='da-DK',timezone_id='Europe/Copenhagen')
                    admin.on('pageerror',lambda e:errors.append(str(e)));admin.on('request',lambda r:requests.append((r.method,r.url)));admin.on('response',lambda r:responses.append(r))
                    admin.goto(origin);admin.locator('#password').fill(password);admin.locator('#loginForm button').click();expect(admin.locator('#app')).to_be_visible()
                    expect(admin.locator('#calendar')).to_contain_text('Musikundervisning')
                    assert not any('/fonts/' in u for _,u in requests),'Default must not load a webfont'
                    admin.locator('[data-page="indstillinger"]').click();expect(admin.locator('#fontChoice')).to_have_value('system')
                    expect(admin.locator('#fontChoice option')).to_have_count(4)
                    admin.locator('#saverDelay').select_option('0');before=len([u for _,u in requests if '/api/state?' in u])
                    admin.locator('#fontChoice').select_option('inter')
                    expect(admin.locator('html')).to_have_attribute('data-font','inter')
                    admin.evaluate('document.fonts.ready')
                    assert admin.evaluate('document.fonts.check(\'16px "FamilieHub Inter"\')'),'Inter did not load'
                    assert 'FamilieHub Inter' in admin.locator('body').evaluate('(el)=>getComputedStyle(el).fontFamily')
                    expect(admin.locator('#saverDelay')).to_have_value('0')
                    assert before==len([u for _,u in requests if '/api/state?' in u]),'Font switching fetched calendars'
                    font_responses=[r for r in responses if r.url.endswith('.woff2')]
                    assert len(font_responses)==1 and font_responses[0].status==200
                    assert 'immutable' in font_responses[0].headers['cache-control']
                    assert all(u.startswith(origin) for _,u in requests),'Unexpected third-party request'
                    if args.artifacts:admin.locator('#fontChoice').locator('xpath=ancestor::section[1]').screenshot(path=str(args.artifacts/'font-settings.png'))
                    admin.reload();expect(admin.locator('#fontChoice')).to_have_value('inter');expect(admin.locator('#saverDelay')).to_have_value('0')
                    admin.locator('[data-page="kalender"]').click();admin.locator('#calendar .event-card').filter(has_text='Musikundervisning').click()
                    expect(admin.locator('.event-time-details dt')).to_have_text(['Start','Slut'])
                    expect(admin.locator('.event-time-details dd').nth(1)).to_contain_text('17.30')
                    expect(admin.locator('#entryForm [name="end"]')).to_have_value(end.strftime('%Y-%m-%dT%H:%M'))
                    admin.locator('#closeModal').click()
                    # A fictional external appointment spanning midnight. Real state is otherwise unchanged.
                    night=start.replace(hour=23,minute=30);night_end=night+timedelta(hours=2)
                    external={'id':'fixture-external','title':'Aftenvagt <test>','external':True,'start_at':night.isoformat(),'end_at':night_end.isoformat(),'location':'Demosted','person_id':person['id'],'source_calendar':'direct:fixture'}
                    def external_state(route):
                        response=route.fetch();data=response.json();data['events'].append(external)
                        route.fulfill(response=response,json=data)
                    admin.route('**/api/state?*',external_state)
                    admin.reload();expect(admin.locator('#calendar')).to_contain_text('Aftenvagt <test>')
                    before_writes=len([u for m,u in requests if m not in ('GET','HEAD')])
                    admin.locator('#calendar .event-card').filter(has_text='Aftenvagt <test>').click()
                    expect(admin.locator('#modalTitle')).to_have_text('Kalenderaftale')
                    expect(admin.locator('.event-time-details dd').first).to_contain_text('23.30')
                    expect(admin.locator('.event-time-details dd').nth(1)).to_contain_text('01.30')
                    expect(admin.locator('#modalBody')).to_contain_text(str(night_end.day)+'.')
                    expect(admin.locator('#modalBody form')).to_have_count(0);expect(admin.locator('#modalBody test')).to_have_count(0)
                    assert before_writes==len([u for m,u in requests if m not in ('GET','HEAD')])
                    if args.artifacts:admin.locator('.dialog').screenshot(path=str(args.artifacts/'event-end-time.png'))
                    admin.locator('#closeModal').click();admin.unroute('**/api/state?*',external_state)
                    # Admin selects font for a paired tablet without changing its scopes.
                    admin.locator('[data-page="indstillinger"]').click();admin.locator('#tabletAddBtn').click()
                    admin.locator('#tabletEditor [name="name"]').fill('K\u00f8kkenets iPad')
                    admin.locator('#tabletEditor [name="font"]').select_option('inter');admin.locator('#tabletEditor [name="saverDelay"]').select_option('0')
                    admin.locator('#tabletEditor [name="can_complete"]').check()
                    with admin.expect_response(lambda r:r.url.endswith('/api/tablets') and r.request.method=='POST') as created:admin.locator('#tabletEditor button[type="submit"]').click()
                    assert created.value.status==201;device=created.value.json();admin.locator('#tabletCodeDone').click()
                    display=browser.new_page(viewport={'width':1024,'height':900},locale='da-DK',timezone_id='America/New_York')
                    display.on('pageerror',lambda e:errors.append(str(e)));tablet_requests=[];display.on('request',lambda r:tablet_requests.append((r.method,r.url)))
                    display.goto(origin+'/tablet');display.locator('#tabletCode').fill(device['pair_code']);display.locator('#tabletPairForm button').click()
                    expect(display.locator('#tabletApp')).to_be_visible();expect(display.locator('html')).to_have_attribute('data-font','inter');display.evaluate('document.fonts.ready')
                    assert display.evaluate('document.fonts.check(\'16px "FamilieHub Inter"\')')
                    assert 'PRIVATE TEST NOTE' not in display.locator('body').inner_text()
                    count=len([u for m,u in tablet_requests if m not in ('GET','HEAD')])
                    display.locator('#tabletEvents button').click();expect(display.locator('#tabletEventModal')).to_be_visible()
                    expect(display.locator('#tabletEventTimes dt')).to_have_text(['Start','Slut'])
                    expect(display.locator('#tabletEventTimes dd').first).to_contain_text('16.00')
                    expect(display.locator('#tabletEventTimes dd').nth(1)).to_contain_text('17.30')
                    display.keyboard.press('Tab');expect(display.locator('#tabletEventClose')).to_be_focused()
                    assert len([u for m,u in tablet_requests if m not in ('GET','HEAD')])==count
                    if args.artifacts:display.screenshot(path=str(args.artifacts/'tablet-event-time.png'),full_page=True)
                    display.set_viewport_size({'width':390,'height':844});assert display.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
                    if args.artifacts:display.screenshot(path=str(args.artifacts/'phone-event-time.png'),full_page=True)
                    display.keyboard.press('Escape');expect(display.locator('#tabletEventModal')).not_to_be_visible()
                    expect(display.locator('#tabletEvents button')).to_be_focused()
                    display.reload();expect(display.locator('html')).to_have_attribute('data-font','inter')
                    card=admin.locator('.tablet-device-card').filter(has_text='K\u00f8kkenets iPad');card.get_by_role('button',name='Redig\u00e9r',exact=True).click()
                    expect(admin.locator('#tabletEditor [name="font"]')).to_have_value('inter')
                    admin.locator('#tabletEditor [name="font"]').select_option('verdana');admin.locator('#tabletEditor button[type="submit"]').click();expect(admin.locator('#modal')).not_to_be_visible()
                    display.reload();expect(display.locator('html')).to_have_attribute('data-font','verdana');expect(display.locator('#tabletTasks input:not(:disabled)')).to_have_count(1)
                    expect(admin.locator('html')).to_have_attribute('data-font','inter')
                    # Failed font request must not block login, text or controls.
                    fallback=browser.new_page(viewport={'width':390,'height':844},locale='da-DK',timezone_id='Europe/Copenhagen')
                    fallback.on('pageerror',lambda e:errors.append(str(e)))
                    fallback.route('**/*.woff2',lambda route:route.abort())
                    fallback.add_init_script("localStorage.setItem('familiehub-display-v1',JSON.stringify({font:'inter',saverDelay:0}))")
                    fallback.goto(origin);fallback.locator('#password').fill(password);fallback.locator('#loginForm button').click();expect(fallback.locator('#calendar')).to_contain_text('Musikundervisning')
                    expect(fallback.locator('html')).to_have_attribute('data-font','inter');expect(fallback.locator('#showDayTasksBtn')).to_be_enabled()
                    assert not errors,'Browser errors: '+str(errors)
                    browser.close()
                print('Fonts, persisted device scopes, no-font default, local cached Inter, fallback, appointment ends, keyboard and phone checks passed.')
            finally:
                server.terminate()
                try:server.wait(timeout=10)
                except subprocess.TimeoutExpired:server.kill();server.wait()

if __name__=='__main__':main()
