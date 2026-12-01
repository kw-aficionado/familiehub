'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const test=require('node:test');
const times=require('../web/event-time.js');
const event=(start,end)=>({start_at:start,end_at:end});
test('appointment detail always provides both labeled times in Copenhagen',()=>{
  const d=times.details(event('2026-12-01T14:00:00Z','2026-12-01T15:30:00Z'));
  assert.match(d.start,/15[.:]00/);assert.match(d.end,/16[.:]30/);assert.equal(d.zone,'Europe/Copenhagen');
  assert.match(times.range(event('2026-12-01T14:00:00Z','2026-12-01T15:30:00Z')),/15[.:]00.*16[.:]30/);
});
test('overnight and year-boundary appointments show actual end date, not just start date',()=>{
  const e=event('2026-12-31T22:30:00Z','2027-01-01T01:00:00Z'),d=times.details(e);
  assert.match(d.start,/31\. december 2026/);assert.match(d.end,/1\. januar 2027/);assert.match(d.end,/02[.:]00/);
  assert.match(times.range(e),/1\. jan/);
});
test('DST spring, repeated autumn hour and explicit offsets remain unambiguous',()=>{
  const spring=times.details(event('2026-03-29T00:30:00Z','2026-03-29T01:30:00Z'));
  assert.match(spring.start,/01[.:]30/);assert.match(spring.end,/03[.:]30/);
  const autumn=times.details(event('2026-10-25T02:30:00+02:00','2026-10-25T02:30:00+01:00'));
  assert.notEqual(autumn.start,autumn.end);assert.match(autumn.start,/02[.:]30/);assert.match(autumn.end,/02[.:]30/);
});
test('all-day source bounds are displayed as given and missing/invalid ends are not invented',()=>{
  const d=times.details(event('2026-12-01T00:00:00+01:00','2026-12-02T00:00:00+01:00'));
  assert.match(d.start,/1\. december/);assert.match(d.end,/2\. december/);assert.match(d.end,/00[.:]00/);
  for(const end of ['',null,undefined,'bad','2026-12-01','2026-12-01T13:00:00Z']){
    assert.equal(times.details(event('2026-12-01T14:00:00Z',end)).end,'Ikke oplyst');
  }
  assert.equal(times.details(null).start,'Ikke oplyst');assert.equal(times.range(null),'Tid ikke oplyst');
});
test('the actual external-event dialog escapes data, shows Slut and performs no write',()=>{
  const src=fs.readFileSync(path.join(__dirname,'../web/app.js'),'utf8');let dialog;
  const escape=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ctx=vm.createContext({window:{FamilyHubEventTime:times,FamilyHubPlanningTools:{sourceLabel:()=> 'Direkte kalender'}},esc:escape,openModal:(title,html)=>{dialog={title,html}}});
  const start=src.indexOf('  function eventTimesHTML('),end=src.indexOf('  function templateOptions()',start);
  assert.ok(start>=0&&end>start);vm.runInContext(src.slice(start,end),ctx);
  ctx.input={...event('2026-12-01T14:00:00Z','2026-12-01T15:30:00Z'),external:true,title:'<script>bad()</script>',location:'<img onerror=bad()>'};
  vm.runInContext('openEvent(input)',ctx);
  assert.match(dialog.html,/<dt>Start<\/dt>/);assert.match(dialog.html,/<dt>Slut<\/dt>/);assert.match(dialog.html,/16[.:]30/);
  assert.ok(!dialog.html.includes('<script>'));assert.ok(!dialog.html.includes('<img '));assert.ok(!dialog.html.includes('<form'));
});
test('both pages load the shared event formatter before consumers and tablet detail is read-only',()=>{
  for(const file of ['index.html','tablet.html']){
    const html=fs.readFileSync(path.join(__dirname,'../web/',file),'utf8');
    assert.ok(html.indexOf('/event-time.js')<html.indexOf(file==='tablet.html'?'/tablet.js':'/app.js'));
  }
  const src=fs.readFileSync(path.join(__dirname,'../web/tablet.js'),'utf8');
  const handler=src.slice(src.indexOf(' function openEventDetails('),src.indexOf(" $('tabletEventClose').addEventListener"));
  assert.ok(!handler.includes('api('));assert.ok(!handler.includes('innerHTML'));assert.match(handler,/textContent=event.title/);
});
