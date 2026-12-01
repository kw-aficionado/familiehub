'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const status = require('../web/status-board.js');
const board = {
 totals:{open:3,overdue:1,done:1,later:1},
 people:[{person_id:'a',open:2,overdue:1,done:0,later:1},{person_id:'b',open:1,overdue:0,done:1,later:0}],
 items:[
  {id:'one',assigned_to:'a',done:false,overdue:false},
  {id:'two',assigned_to:'a',done:false,overdue:true},
  {id:'three',assigned_to:'b',done:false,overdue:false},
  {id:'four',assigned_to:'b',done:true,overdue:false},
  {id:'five',assigned_to:'a',done:false,overdue:false,later:true},
 ],
};
test('status open counts exclude deferred and completed items; overdue is a subset',()=>{
 assert.equal(status.selectItems(board,'','open').length,3);
 assert.equal(status.selectItems(board,'','overdue').length,1);
 assert.equal(status.selectItems(board,'','later').length,1);
 assert.equal(status.selectItems(board,'','done').length,1);
 assert.equal(status.countFor(board,'a').open,2);
});
test('person filters select exact owners, including preserved residual owners',()=>{
 assert.deepEqual(status.selectItems(board,'a','open').map(x=>x.id),['one','two']);
 assert.deepEqual(status.selectItems(board,'b','done').map(x=>x.id),['four']);
});
test('unknown board is not silently reported as a zero count',()=>{
 assert.equal(status.countFor(null,'a'),null);
 assert.deepEqual(status.selectItems(null,'a','open'),[]);
 assert.equal(status.countFor(board,'unknown').open,0);
});
test('same title never deduplicates distinct personal work',()=>{
 const b={items:[{id:'a',assigned_to:'a',title:'Pack bag'},{id:'b',assigned_to:'b',title:'Pack bag'}]};
 assert.equal(status.selectItems(b,'','open').length,2);
});
test('status UI introduces neither polling nor AI nor external requests',()=>{
 const text=fs.readFileSync('web/status-board.js','utf8');
 assert.doesNotMatch(text,/setInterval|setTimeout|\/api\/ai|https?:\/\//);
 assert.match(text,/slice\(0,st\.limit\)/);
 assert.match(text,/_statusSignature===signature/);
});
test('tablets have a separate optional needs permission and task-only refresh',()=>{
 const js=fs.readFileSync('web/tablet.js','utf8');
 assert.match(js,/state\.device\.can_needs/);
 assert.match(js,/api\('status'\)/);
 assert.match(fs.readFileSync('web/tablet-admin.js','utf8'),/name="can_needs"/);
 assert.match(fs.readFileSync('tablets.go','utf8'),/json:"can_needs"/);
});
test('both entrypoints load status code before the app and have board hosts',()=>{
 const home=fs.readFileSync('web/index.html','utf8'),tablet=fs.readFileSync('web/tablet.html','utf8');
 assert.ok(home.indexOf('/status-board.js')<home.indexOf('/app.js'));
 assert.ok(tablet.indexOf('/status-board.js')<tablet.indexOf('/tablet.js'));
 assert.doesNotMatch(home,/id="(?:homeStatus|tasksStatus)"/);
 assert.match(home,/data-page="statistik" href="#statistik"/);
 assert.ok(home.indexOf('id="statisticsPage"')<home.indexOf('id="statisticsStatus"'));
 assert.ok(tablet.indexOf('id="tabletStatisticsPage"')<tablet.indexOf('id="tabletStatus"'));
 assert.match(tablet,/id="tabletDayPage"/);assert.match(tablet,/id="tabletPageLink"/);
 assert.match(tablet,/id="tabletBuild"/);
});

test('actual tablet startup declares its status controller and reaches the first load',()=>{
 const vm=require('node:vm');let loads=0,watchers=0;
 function element(){return {classList:{contains:()=>true,toggle(){},add(){},remove(){}},querySelector:()=>element(),addEventListener(){},replaceChildren(){},focus(){},setAttribute(){}}}
 const elements=new Map();const document={getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id)},addEventListener(){},documentElement:{contains:()=>false,setAttribute(){}},querySelectorAll:()=>[]};
 const window={FamilyHubPlannerDates:{today:()=> '2026-12-01'},FamilyHubSaverSchedule:{normalize:()=>({})},FamilyHubLoginWait:{install:()=>({})},FamilyHubStatusBoard:{setup:()=>({clear(){},stale(){},setBoard(){}})},FamilyHubFollowup:{setup:()=>({clear(){},setBoard(){}})},FamilyHubDayRollover:{watch:()=>{watchers++}},addEventListener(){}};
 const context={window,document,console,Date,Intl,setInterval(){},fetch(){loads++;return new Promise(()=>{})},encodeURIComponent};
 assert.doesNotThrow(()=>vm.runInNewContext(fs.readFileSync('web/tablet.js','utf8'),context));
 assert.equal(loads,1);assert.equal(watchers,1);
});

test('real badge rendering hides all stale counts and restores fresh counts after reconnect',()=>{
 const vm=require('node:vm');
 function element(tag,text=''){
  return {tagName:tag,ownText:text,children:[],attributes:{},parent:null,className:'',title:'',
   get textContent(){return this.ownText+this.children.map(c=>c.textContent).join('')},
   set textContent(value){this.ownText=String(value);this.children=[]},
   setAttribute(key,value){this.attributes[key]=String(value)},
   getAttribute(key){return this.attributes[key]??null},
   removeAttribute(key){delete this.attributes[key];if(key==='title')this.title=''},
   appendChild(child){child.parent=this;this.children.push(child);return child},
   remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this)},
   querySelector(selector){return this.children.find(c=>selector==='.status-filter-count'&&c.className.includes('status-filter-count'))||null},
  };
 }
 const all=element('button','Alle');all.setAttribute('data-person-id','');all.setAttribute('aria-label','Alle');
 const person=element('button','Maja');person.setAttribute('data-person-id','a');person.setAttribute('aria-label','Maja');
 const host={querySelectorAll:()=>[all,person]};
 let today='2026-12-01',online=true;
 const window={FamilyHubPlannerDates:{today:()=>today}};
 const document={getElementById:()=>host,createElement:tag=>element(tag)};
 vm.runInNewContext(fs.readFileSync('web/status-board.js','utf8'),{window,document});
 const ui=window.FamilyHubStatusBoard.setup({hosts:[],filterHosts:['filters'],isOnline:()=>online});
 const data={...board,today};
 ui.setBoard(data);
 assert.equal(all.querySelector('.status-filter-count').textContent,'3');
 assert.equal(person.querySelector('.status-filter-count').textContent,'2');
 assert.equal(person.querySelector('.status-filter-count').children.length,0);
 assert.equal(person.getAttribute('aria-label'),'Maja \u00b7 2 \u00e5bne i dag, heraf 1 forsinkede');
 ui.render();assert.equal(person.getAttribute('aria-label'),'Maja \u00b7 2 \u00e5bne i dag, heraf 1 forsinkede');
 online=false;ui.stale('Offline');
 function assertUnknown(){
  for(const b of [all,person]){
   const badge=b.querySelector('.status-filter-count');
   assert.equal(badge.textContent,'?');assert.equal(badge.children.length,0);
   assert.doesNotMatch(badge.className,/overdue/);assert.match(b.title,/Status ukendt/);
   assert.doesNotMatch(b.title,/\d/);
  }
 }
 assertUnknown();
 ui.decorate('filters');assertUnknown(); // Changing a person filter cannot restore stale counts.
 ui.setBoard(data);assertUnknown(); // An offline response is not a fresh status.
 online=true;ui.setBoard(data);
 assert.equal(all.querySelector('.status-filter-count').textContent,'3');
 today='2026-12-02';ui.render();assertUnknown(); // A suspended page resumes on a different day.
 ui.setBoard({...data,today,totals:{...data.totals,open:0,overdue:0}});
 assert.equal(all.querySelector('.status-filter-count').textContent,'0');
 ui.clear();
 for(const b of [all,person]){assert.equal(b.querySelector('.status-filter-count'),null);assert.equal(b.title,'')}
});

test('cleared status renders again after login even when the data is unchanged',()=>{
 const vm=require('node:vm');
 function element(){
  const classes=new Set();
  return {children:[],classList:{add(x){classes.add(x)},remove(x){classes.delete(x)},contains(x){return classes.has(x)}},
   appendChild(child){this.children.push(child);return child},replaceChildren(){this.children=[]},
   setAttribute(){},addEventListener(){},querySelectorAll:()=>[],contains:()=>false};
 }
 let pageVisible=true;
 const host=element(),window={FamilyHubPlannerDates:{today:()=> '2026-12-01'}};
 const document={getElementById:()=>host,createElement:()=>element(),activeElement:null};
 vm.runInNewContext(fs.readFileSync('web/status-board.js','utf8'),{window,document,Intl,Date});
 const ui=window.FamilyHubStatusBoard.setup({hosts:['board'],filterHosts:[],isVisible:()=>pageVisible,filter:()=>'',nameOf:()=> 'Family'});
 const data={today:'2026-12-01',items:[],people:[],totals:{open:0,overdue:0,done:0,later:0},needs:{series:[],occurrences:[]}};
 pageVisible=false;ui.setBoard(data);assert.equal(host.children.length,0,'Hidden statistics must not render large lists');
 pageVisible=true;ui.render();const initial=host.children.length;assert.ok(initial>0);
 ui.clear();assert.equal(host.children.length,0);assert.equal(host.classList.contains('hidden'),true);
 ui.setBoard(data);assert.equal(host.classList.contains('hidden'),false);assert.equal(host.children.length,initial);
});
