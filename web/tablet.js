/* Limited family display: separately opted-in today ticks and residual actions. */
(function(){
 'use strict';
 var $=function(id){return document.getElementById(id)},csrf='',state=null,sequence=0,selected='',configuredFilter=null,followToday=true,day=window.FamilyHubPlannerDates.today(),lastActivity=Date.now(),visible=false,online=false;
 var followupTools=null,eventOpener=null,statusTools=null;
 var prefs=window.FamilyHubSaverSchedule.normalize(),wait=window.FamilyHubLoginWait.install($('tabletPairForm').querySelector('button'),$('tabletPairWait'));
 function node(tag,text,cls){var n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
 function show(id,yes){$(id).classList.toggle('hidden',!yes)}
 function fmt(date,options){return new Intl.DateTimeFormat('da-DK',Object.assign({timeZone:'Europe/Copenhagen'},options)).format(date)}
 function name(id){var person=state&&state.people.find(function(p){return p.id===id});return person?person.name:'F\u00e6lles'}
 function color(id){var person=state&&state.people.find(function(p){return p.id===id});return person&&/^#[0-9a-f]{6}$/i.test(person.color)?person.color:'#8ba5a8'}
 async function api(path,method,body){var headers={};if(body!==undefined)headers['Content-Type']='application/json';if(method==='POST'){headers['X-CSRF-Token']=csrf;headers['X-FH-Pairing']='1'}var r=await fetch('/api/tablet/'+path,{method:method||'GET',credentials:'same-origin',cache:'no-store',headers:headers,body:body===undefined?undefined:JSON.stringify(body)});var d=await r.json().catch(function(){return null});if(!r.ok||!d){var e=new Error(d&&d.error?d.error:'Forbindelsen til FamilieHub kunne ikke oprettes.');e.status=r.status;e.retryAfter=d&&d.retry_after||r.headers.get('Retry-After');throw e}return d}
 function reset(message){if(statusTools)statusTools.clear();closeEventDetails();if(followupTools)followupTools.clear();sequence++;csrf='';state=null;online=false;configuredFilter=null;selected='';visible=false;show('tabletSaver',false);show('tabletApp',false);show('tabletPairing',true);$('tabletTasks').replaceChildren();$('tabletEvents').replaceChildren();$('tabletFilters').replaceChildren();$('tabletPairError').textContent=message||'';$('tabletCode').value=''}
 function connection(ok,text){online=ok;if(!ok&&statusTools)statusTools.stale('Viser senest hentede tal. Afkrydsning er sl\u00e5et fra.');$('tabletConnection').textContent=text;$('tabletConnection').className='connection'+(ok?'':' offline');if(!ok)document.querySelectorAll('#tabletTasks input,#tabletFollowup button').forEach(function(n){n.disabled=true})}
 function render(){
  var displayedDay=state.day,d=state.device;if(followupTools)followupTools.setBoard(state.followup||null);prefs=window.FamilyHubSaverSchedule.normalize(d.display);document.documentElement.setAttribute('data-font',prefs.font);if(configuredFilter!==d.person_filter){configuredFilter=d.person_filter;selected=configuredFilter||''}
  if(selected&&!state.people.some(function(p){return p.id===selected}))selected='';if(followupTools)followupTools.render();
  $('tabletName').textContent=d.name;$('tabletDate').textContent=fmt(new Date(displayedDay+'T12:00:00Z'),{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  $('tabletAccess').textContent=d.can_complete?'Kan afkrydse dagens opgaver \u00b7 Ingen administratoradgang':'Kun visning \u00b7 Ingen administratoradgang';if(d.can_followup)$('tabletAccess').textContent=(d.can_complete?'Dagens opgaver og restopgaver':'Restopgaver')+' kan afsluttes \u00b7 Ingen administratoradgang';
  $('tabletWarning').textContent=state.warning||'';show('tabletWarning',!!state.warning);
  var filters=$('tabletFilters');filters.replaceChildren();[{id:'',name:'Alle'}].concat(state.people).forEach(function(person){var b=node('button',undefined,'chip'+(selected===person.id?' selected':''));b.type='button';if(person.id){var dot=node('i',undefined,'dot');dot.setAttribute('aria-hidden','true');dot.style.backgroundColor=color(person.id);b.appendChild(dot)}b.appendChild(document.createTextNode(person.name));b.setAttribute('data-person-id',person.id);b.setAttribute('aria-label',person.name);b.setAttribute('aria-pressed',String(selected===person.id));b.addEventListener('click',function(){selected=person.id;render()});filters.appendChild(b)});
  var events=state.events.filter(function(e){return !selected||e.person_id===selected||e.pickup_by===selected||(e.person_ids||[]).indexOf(selected)!==-1}).sort(function(a,b){return a.start_at.localeCompare(b.start_at)}),er=$('tabletEvents');er.replaceChildren();
  if(!events.length)er.appendChild(node('p','Ingen aftaler denne dag.','muted'));
  events.forEach(function(event){var row=node('button',undefined,'activity-row tablet-event-button'),dot=node('span',undefined,'activity-dot');row.type='button';row.setAttribute('aria-haspopup','dialog');row.addEventListener('click',function(){openEventDetails(event,row)});dot.style.backgroundColor=color(event.person_id);row.appendChild(dot);var text=node('span');text.appendChild(node('strong',event.title));text.appendChild(node('small',window.FamilyHubEventTime.range(event)+' \u00b7 '+name(event.person_id)));row.appendChild(text);er.appendChild(row)});
  var tasks=state.tasks.filter(function(t){return !selected||t.assigned_to===selected}).sort(function(a,b){return Number(a.done)-Number(b.done)||a.title.localeCompare(b.title,'da')}),tr=$('tabletTasks');tr.replaceChildren();$('tabletTaskCount').textContent='('+tasks.length+')';
  if(!tasks.length)tr.appendChild(node('p','Ingen opgaver denne dag.','muted'));
  tasks.forEach(function(task){var row=node('label',undefined,'task-row'+(task.done?' tablet-task-done':'')),check=node('input');check.type='checkbox';check.checked=task.done;check.disabled=!online||!d.can_complete||state.day!==state.today||displayedDay!==day||displayedDay!==window.FamilyHubPlannerDates.today()||task.followup_status==='excused'||task.followup_status==='superseded';check.setAttribute('aria-label','Fuldf\u00f8r '+task.title);row.style.borderLeft='4px solid '+color(task.assigned_to);row.style.paddingLeft='12px';row.appendChild(check);var text=node('div',undefined,'task-text');text.appendChild(node('strong',task.title,task.done?'strike':''));text.appendChild(node('small',name(task.assigned_to)));if(followupTools){var badge=followupTools.badge(task);if(badge)text.appendChild(badge)}row.appendChild(text);tr.appendChild(row);
   check.addEventListener('change',async function(){var done=check.checked,chosenDay=displayedDay;check.disabled=true;if(chosenDay!==window.FamilyHubPlannerDates.today()){await load();return}try{await api('tasks/'+task.id+'/toggle','POST',{day:chosenDay,done:done});await load()}catch(e){if(e.status===401){reset(e.message);return}check.checked=!done;await load();$('tabletWarning').textContent=e.message;show('tabletWarning',true);}});
  });
  syncTabletPage();if(statusTools)statusTools.setBoard(state.followup&&state.followup.status_board);if(state.build)$('tabletBuild').textContent='FamilieHub '+state.build.version+' \u00b7 Build '+String(state.build.commit||'dev').slice(0,8);
  $('tabletUpdated').textContent='Opdateret '+fmt(new Date(),{hour:'2-digit',minute:'2-digit'})+' \u00b7 Ny parring senest '+fmt(new Date(d.absolute_expires),{day:'numeric',month:'short',year:'numeric'});tick();
 }
 function isStatistics(){return (window.location.hash||'').toLowerCase()==='#statistik'}
 function syncTabletPage(){
  var stats=isStatistics();show('tabletStatisticsPage',stats);show('tabletDayPage',!stats);show('tabletDateNavigation',!stats);
  $('tabletPageTitle').textContent=stats?'Statistik':'Familiens dag';
  $('tabletPageLink').textContent=stats?'Tilbage til dagen':'Statistik';$('tabletPageLink').setAttribute('href',stats?'#dag':'#statistik');
  document.title=stats?'FamilieHub - Statistik':'FamilieHub - Tablet';
  if(stats)$('tabletDate').textContent=fmt(new Date(window.FamilyHubPlannerDates.today()+'T12:00:00Z'),{weekday:'long',day:'numeric',month:'long',year:'numeric'});
 }
 window.addEventListener('hashchange',function(){syncTabletPage();if(state)render()});
 async function load(){var n=++sequence;if(followToday)day=window.FamilyHubPlannerDates.today();var requested=day;try{var data=await api('state?day='+encodeURIComponent(requested));if(n!==sequence)return;state=data;csrf=data.csrf;connection(true,'Online');show('tabletPairing',false);show('tabletApp',true);render()}catch(e){if(n!==sequence)return;if(e.status===401){reset(e.message);return}connection(false,'Offline \u2013 pr\u00f8ver igen');if(!state){show('tabletPairing',true);$('tabletPairError').textContent=e.message}else{$('tabletWarning').textContent='Viser senest hentede data. Afkrydsning er sl\u00e5et fra, indtil forbindelsen virker.';show('tabletWarning',true)}}}
 async function loadStatus(){if(!state)return load();var n=++sequence;try{var data=await api('status');if(n!==sequence)return;state.followup=data.followup;state.device=data.device;state.today=data.today;connection(true,'Online');var b=data.followup.status_board;if(state.day===b.today)state.tasks.forEach(function(t){var item=b.items.find(function(i){return i.kind==='task'&&i.id===t.id});if(item)t.done=item.done});render()}catch(e){if(n!==sequence)return;if(e.status===401){reset(e.message);return}connection(false,'Status kunne ikke opdateres')}}
 $('tabletPairForm').addEventListener('submit',async function(e){e.preventDefault();if(wait.blocked())return;wait.busy(true);$('tabletPairError').textContent='';try{await api('pair','POST',{code:$('tabletCode').value});$('tabletCode').value='';followToday=true;lastActivity=Date.now();await load()}catch(err){$('tabletPairError').textContent=err.message;if(err.status===429)wait.start(err.retryAfter)}finally{wait.busy(false)}});
 function move(amount){var d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+amount);day=d.toISOString().slice(0,10);followToday=day===window.FamilyHubPlannerDates.today();load()}
 $('tabletPrev').addEventListener('click',function(){move(-1)});$('tabletNext').addEventListener('click',function(){move(1)});$('tabletToday').addEventListener('click',function(){followToday=true;load()});
 $('tabletDisconnect').addEventListener('click',async function(){if(!confirm('Afbryd denne tablet? En ny engangskode kr\u00e6ves for at forbinde igen.'))return;try{await api('disconnect','POST',{});reset('Tabletten er afbrudt.')}catch(e){$('tabletWarning').textContent=e.message;show('tabletWarning',true)}});
 function closeEventDetails(){
  show('tabletEventModal',false);$('tabletEventTitle').textContent='';$('tabletEventTimes').replaceChildren();
  if(eventOpener&&document.documentElement.contains(eventOpener))eventOpener.focus();else if(state)$('tabletToday').focus();eventOpener=null;
 }
 function openEventDetails(event,opener){
  var times=window.FamilyHubEventTime.details(event);eventOpener=opener;
  $('tabletEventTitle').textContent=event.title;var list=$('tabletEventTimes');list.replaceChildren();
  [['Start',times.start],['Slut',times.end]].forEach(function(pair){list.appendChild(node('dt',pair[0]));list.appendChild(node('dd',pair[1]))});
  show('tabletEventModal',true);$('tabletEventClose').focus();
 }
 $('tabletEventClose').addEventListener('click',closeEventDetails);
 $('tabletEventBackdrop').addEventListener('click',closeEventDetails);
 $('tabletEventModal').addEventListener('keydown',function(e){if(e.key==='Escape'){e.preventDefault();closeEventDetails()}else if(e.key==='Tab'){e.preventDefault();$('tabletEventClose').focus()}});
 function activity(){lastActivity=Date.now();visible=false;show('tabletSaver',false)}
 function tick(){
  var now=new Date(),parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Copenhagen',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(now),h=0,m=0;parts.forEach(function(p){if(p.type==='hour')h=Number(p.value)%24;if(p.type==='minute')m=Number(p.value)});
  function mins(value){return Number(value.slice(0,2))*60+Number(value.slice(3))}
  var from=mins(prefs.nightFrom),to=mins(prefs.nightTo),current=h*60+m,dark=prefs.theme==='dark'||prefs.theme==='auto'&&(from>to?(current>=from||current<to):(current>=from&&current<to));document.documentElement.setAttribute('data-theme',dark?'dark':'light');
  var allowed=!!state&&!document.hidden&&$('tabletEventModal').classList.contains('hidden')&&window.FamilyHubSaverSchedule.allowed(now,prefs);
  visible=allowed&&(Date.now()-lastActivity>=prefs.saverDelay*60000);show('tabletSaver',visible);
  if(visible){$('tabletSaverClock').textContent=fmt(now,{hour:'2-digit',minute:'2-digit'});$('tabletSaverDate').textContent=fmt(now,{weekday:'long',day:'numeric',month:'long'})}
 }
 ['pointerdown','keydown','touchstart','wheel'].forEach(function(type){document.addEventListener(type,activity,{passive:true})});
 document.addEventListener('visibilitychange',function(){activity();if(!document.hidden)load()});
 window.addEventListener('pageshow',function(e){if(e.persisted){activity();load()}});
 window.addEventListener('online',load);
 statusTools=window.FamilyHubStatusBoard.setup({tablet:true,hosts:['tabletStatus'],isVisible:isStatistics,colorOf:color,filterHosts:['tabletFilters'],isOnline:function(){return online},api:api,nameOf:name,filter:function(){return selected},setFilter:function(id){selected=id;render()},permissions:function(){return state?{can_complete:state.device.can_complete,can_followup:state.device.can_followup,can_needs:state.device.can_needs}:null},canAct:function(item){if(!online||!state)return false;return item.kind==='task'?state.device.can_complete:item.kind==='followup'?state.device.can_followup:state.device.can_needs},refresh:loadStatus});
 followupTools=window.FamilyHubFollowup.setup({tablet:true,api:api,nameOf:name,filter:function(){return selected},canAct:function(){return online&&state&&state.device.can_followup},afterChange:load});
 // Invalidate old requests at midnight even while the screensaver is visible.
 window.FamilyHubDayRollover.watch({onChange:function(next,previous){
  if(followToday||day===previous){day=next;followToday=true}
  sequence++;
  if(state){connection(false,'Opdaterer dagens overblik...');load()}
  return true;
 }});
 setInterval(function(){if(!document.hidden)load()},30000);setInterval(tick,1000);load();
})();
