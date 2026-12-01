/* FamilieHub: zero-dependency, iPadOS 15-compatible frontend. */
(function () {
  'use strict';
  var S = {csrf:'', account:null, accounts:[], view:'day', weekStart:1, focus:familyToday(), filter:'', people:[], events:[], tasks:[], templates:[], allTasks:[], settingsOpen:false, settingsTab:'templates', settingsQuery:'', page:'kalender', taskPeriod:'today', taskFocus:familyToday(), taskFilter:'', statsFilter:'', taskStatus:'all', weekEntries:[], todayEvents:[], todayDate:'', loading:0, taskLoading:0, socket:null};
  var planningTools=null,tabletTools=null,followupTools=null,dayRollover=null,statusTools=null,needsAdmin=null;
  var $ = function(id){return document.getElementById(id)};
  function el(tag,props,text){var x=document.createElement(tag);if(props)Object.keys(props).forEach(function(k){x.setAttribute(k,props[k])});if(text!==undefined)x.textContent=text;return x}
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  // Use the family's Copenhagen date, also when a device is in another timezone.
  function familyToday(){return new Date(window.FamilyHubPlannerDates.today()+'T12:00:00')}
  function pad(n){return String(n).padStart(2,'0')}
  function dayString(d){return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())}
  function localMidnight(d){return new Date(d.getFullYear(),d.getMonth(),d.getDate())}
  function addDays(d,n){return new Date(d.getFullYear(),d.getMonth(),d.getDate()+n)}
  function startWeek(d){var w=d.getDay(),first=S&&Number.isInteger(S.weekStart)?S.weekStart:1;return addDays(d,-((w-first+7)%7))}
  function formatDate(d,opt){return new Intl.DateTimeFormat('da-DK',opt).format(d)}
  function clock(s){return formatDate(new Date(s),{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Europe/Copenhagen'})}
  function dateTimeInput(d){return dayString(d)+'T'+pad(d.getHours())+':'+pad(d.getMinutes())}
  function cleanInput(s){var d=new Date(s);return isNaN(d.getTime())?'':d.toISOString()}
  function member(id){return S.people.find(function(x){return x.id===id})||null}
  function nameOf(id){var p=member(id);return p?p.name:'Ingen'}
  function colorOf(id){var p=member(id);return p?p.color:'#8ba5a8'}
  // Category colours apply only when no tagged family member takes precedence.
  var categoryColors={sport:'#2086b5',skole:'#8158b1',arbejde:'#718096',hjemme:'#dc8a29',familie:'#cf578f',fritid:'#2a9d8f',privat:'#798087',legeaftale:'#e86a3c'};
  function colorsOf(ev){
    var ids=ev.person_ids&&ev.person_ids.length?ev.person_ids:(ev.person_id?[ev.person_id]:[]),colors=[];
    ids.forEach(function(id){var p=member(id);if(p&&colors.indexOf(p.color)===-1)colors.push(p.color)});
    if(!colors.length)colors.push(categoryColors[ev.category]||'#8ba5a8');
    return colors;
  }
  function tint(hex,alpha){var v=hex.substring(1);return 'rgba('+parseInt(v.substring(0,2),16)+','+parseInt(v.substring(2,4),16)+','+parseInt(v.substring(4,6),16)+','+alpha+')'}
  function matchesPersonFilter(ev){return !S.filter||ev.person_id===S.filter||ev.pickup_by===S.filter||(ev.person_ids||[]).indexOf(S.filter)!==-1}
  function stripeOf(colors){if(colors.length===1)return colors[0];var stops=[];colors.forEach(function(c,i){var a=100*i/colors.length,b=100*(i+1)/colors.length;stops.push(c+' '+a+'%');stops.push(c+' '+b+'%')});return 'linear-gradient(to bottom,'+stops.join(',')+')'}
  function show(id){$(id).classList.remove('hidden')}
  function hide(id){$(id).classList.add('hidden')}
  function errorMessage(x){return x&&x.error?x.error:'Der opstod en fejl. Prøv igen.'}
  function setOnline(v){if(!v&&statusTools)statusTools.stale('Forbindelsen er usikker. Viser senest hentede tal.');$('connection').textContent=v?'● Online':'● Offline';$('connection').className='connection '+(v?'':'offline')}
  async function api(path,method,body){
    var opts={method:method||'GET',credentials:'same-origin',headers:{}};
    if(body!==undefined){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body)}
    if(opts.method!=='GET')opts.headers['X-CSRF-Token']=S.csrf;
    var resp=await fetch(path,opts);
    var data=await resp.json().catch(function(){return null});
    if(data===null){
      var code='HTTP '+resp.status;
      var gateway=resp.status===502||resp.status===503||resp.status===504;
      throw new Error(gateway
        ?'FamilieHubs proxy svarede '+code+' uden JSON. AI-serveren kan være utilgængelig eller for langsom. Kontrollér forbindelsen fra FamilieHub-serveren.'
        :'FamilieHub modtog et svar uden gyldig JSON ('+code+'). Kontrollér server- og proxylog.');
    }
    if(resp.status===401&&path!=='/api/login'){if(typeof followupTools!=='undefined'&&followupTools)followupTools.clear();hide('app');show('login');throw new Error('Session udløbet. Log ind igen.')}
    if(!resp.ok){var error=new Error(errorMessage(data));error.status=resp.status;error.retryAfter=data.retry_after||resp.headers.get('Retry-After');throw error}return data;
  }
  async function init(){
    try{var d=await api('/api/session');if(d.authenticated){S.csrf=d.csrf;S.account=d.account||{role:'admin',username:'Administrator'};hide('login');show('app');await load();syncPage();listen();scheduleSaver()}else{show('login')}}catch(e){show('login');$('loginError').textContent=e.message}
  }
  // Advance only a view following today/current week; preserve deliberate browsing.
  function rolloverDay(next,previous){
    if(!$('modal').classList.contains('hidden'))return false;
    if(statusTools)statusTools.stale('Henter den nye dags status...');
    var prior=new Date(previous+'T12:00:00'),current=new Date(next+'T12:00:00');
    var home=dayString(S.focus)===previous||(S.view==='week'&&dayString(startWeek(S.focus))===dayString(startWeek(prior)));
    var tasks=dayString(S.taskFocus)===previous||(S.taskPeriod==='week'&&dayString(startWeek(S.taskFocus))===dayString(startWeek(prior)));
    if(home){S.focus=current;S.events=[];S.tasks=[]}
    if(tasks){S.taskFocus=new Date(current.getTime());S.weekEntries=[]}
    S.todayDate=next;S.todayEvents=[];
    // Responses started yesterday must not restore yesterday's tasks or owner.
    S.loading++;S.taskLoading++;
    if(S.csrf&&$('login').classList.contains('hidden')){
      render();
      if(home){$('taskList').replaceChildren(el('p',{'class':'muted'},'Henter den nye dags opgaver...'));$('calendar').replaceChildren(el('p',{'class':'muted'},'Henter den nye dags aftaler...'))}
      $('todayList').replaceChildren(el('p',{'class':'muted'},'Henter dagens aftaler...'));
      if(S.page==='opgaver'){$('tasksPageList').replaceChildren(el('p',{'class':'muted'},'Opdaterer opgaver...'));refreshTaskView()}
      load();
      if(typeof saverVisible!=='undefined'&&saverVisible)updateSaver();
    }
    return true;
  }
  function refreshTaskView(){
    if(S.page==='opgaver')loadTasksPage().catch(function(err){$('tasksPageList').replaceChildren(el('p',{'class':'error'},'Kunne ikke hente opgaver: '+err.message))});
  }
  function refreshLiveViews(){
    if(document.hidden)return;
    if(dayRollover&&dayRollover.check())return;
    if(!S.csrf||!$('login').classList.contains('hidden'))return;
    load();refreshTaskView();
  }
  function range(){var start=S.view==='week'?startWeek(S.focus):localMidnight(S.focus),end=addDays(start,S.view==='week'?7:1);return {start:start,end:end}}
  async function load(){
    var token=++S.loading,r=range(),day=dayString(S.focus);
    try{var p=new URLSearchParams({start:r.start.toISOString(),end:r.end.toISOString(),day:day});var data=await api('/api/state?'+p.toString());if(token!==S.loading)return;
      var priorWeekStart=S.weekStart;S.weekStart=Number.isInteger(data.week_start)?data.week_start:1;if(S.view==='week'&&priorWeekStart!==S.weekStart){load();return}S.people=data.people||[];S.events=data.events||[];S.todayEvents=data.today_events||[];S.todayDate=data.today_date||window.FamilyHubPlannerDates.today();S.tasks=data.tasks||[];render();setOnline(true);if(followupTools)followupTools.refresh();
      $('warning').textContent=data.warning||'';data.warning?show('warning'):hide('warning');$('updated').textContent='Opdateret '+formatDate(new Date(),{hour:'2-digit',minute:'2-digit'});
    }catch(e){if(token!==S.loading)return;setOnline(false);$('warning').textContent='Kunne ikke hente data: '+e.message;show('warning')}
  }
  function listen(){if(S.socket)S.socket.close();S.socket=new EventSource('/api/stream');S.socket.addEventListener('changed',function(){load();if(S.page==='opgaver')loadTasksPage().catch(function(){});if(S.settingsOpen)refreshSettingsData().catch(function(){})});S.socket.onerror=function(){setOnline(false)};S.socket.addEventListener('connected',function(){setOnline(true)})}
  function navigate(n){S.focus=addDays(S.view==='week'?startWeek(S.focus):S.focus,(S.view==='week'?7:1)*n);load()}
  function updateCalendarViewButtons(){
    ['day','week'].forEach(function(view){
      var button=$(view+'Btn'),active=S.view===view;
      button.classList.toggle('active',active);
      button.setAttribute('aria-pressed',String(active));
    });
  }
  function setView(v){S.view=v;updateCalendarViewButtons();load()}
  function render(){
    updateCalendarViewButtons();
    var r=range();$('currentDate').textContent=formatDate(S.focus,{weekday:'long',day:'numeric',month:'long',year:'numeric'}).toUpperCase();
    $('viewTitle').textContent=S.view==='week'?('Ugeoverblik · '+formatDate(r.start,{day:'numeric',month:'short'})+' – '+formatDate(addDays(r.start,6),{day:'numeric',month:'short',year:'numeric'})):'Dagsoverblik';
    $('taskDate').textContent='Opgaver for '+formatDate(S.focus,{weekday:'long',day:'numeric',month:'long'});
    renderFilters();renderCalendar();renderTasks();renderToday();if(S.page==='statistik')renderStatistics();if(statusTools)statusTools.render();if(typeof followupTools!=='undefined'&&followupTools)followupTools.render();
  }
  function weekNumber(date){var d=new Date(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate()));d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));var start=new Date(Date.UTC(d.getUTCFullYear(),0,1));return Math.ceil((((d-start)/86400000)+1)/7)}
  function renderFilters(){var root=$('peopleFilters');root.replaceChildren();var all=el('button',{'class':'chip'+(!S.filter?' selected':''),'type':'button'},'Alle');all.setAttribute('data-person-id','');all.setAttribute('aria-label','Alle');all.addEventListener('click',function(){S.filter='';render()});root.appendChild(all);
    S.people.forEach(function(p){var b=el('button',{'class':'chip'+(S.filter===p.id?' selected':''),'type':'button'});b.setAttribute('data-person-id',p.id);b.setAttribute('aria-label',p.name);var dot=el('i',{'class':'dot'});dot.style.background=p.color;b.appendChild(dot);b.appendChild(document.createTextNode(p.name));b.addEventListener('click',function(){S.filter=S.filter===p.id?'':p.id;render()});root.appendChild(b)})
  }
  function filteredEvents(){return S.events.filter(matchesPersonFilter)}
  function matchesDay(ev,date){var st=new Date(ev.start_at),en=new Date(ev.end_at),start=localMidnight(date),end=addDays(start,1);return st<end&&en>start}
  function eventCard(ev){
    var node=el('button',{'class':'event-card','type':'button','title':ev.external?'Ekstern kalender: kun læsning':'Tryk for at redigere'});
    var colors=colorsOf(ev);
    node.style.setProperty('--event-stripe',stripeOf(colors));
    node.style.backgroundColor=tint(colors[0],0.09);
    node.style.setProperty('--event-dark-tint',tint(colors[0],0.22));
    node.style.setProperty('--event-dark-hover',tint(colors[0],0.30));
    var meta=el('span',{'class':'event-meta'});
    meta.appendChild(el('span',{'class':'event-time'},window.FamilyHubEventTime.range(ev)));
    if(ev.external)meta.appendChild(el('span',{'class':'external-symbol','aria-label':'Ekstern kalender'},'↗'));
    if(ev.category)meta.appendChild(el('span',{'class':'event-category'},'#'+ev.category));
    node.appendChild(meta);
    node.appendChild(el('span',{'class':'event-name'},ev.title));
    node.addEventListener('click',function(){openEvent(ev)});return node;
  }
  function renderCalendar(){var root=$('calendar');root.replaceChildren();root.className='calendar '+(S.view==='week'?'week-view':'day-view');var days=S.view==='week'?7:1;var start=range().start,events=filteredEvents();
    for(var i=0;i<days;i++){(function(date){var column=el('div',{'class':'day-column'+(dayString(date)===window.FamilyHubPlannerDates.today()?' is-today':'')});var heading=el('button',{'class':'day-heading','type':'button'});heading.appendChild(el('span',{'class':'weekday'},formatDate(date,{weekday:'short'})));heading.appendChild(el('strong',null,String(date.getDate())));heading.addEventListener('click',function(){S.focus=new Date(date);setView('day')});column.appendChild(heading);
      var items=events.filter(function(e){return matchesDay(e,date)}).sort(function(a,b){return a.start_at.localeCompare(b.start_at)});
      if(!items.length){var empty=el('div',{'class':'day-empty'},'Ingen aftaler');column.appendChild(empty)}
      items.forEach(function(e){column.appendChild(eventCard(e))});root.appendChild(column)
    })(addDays(start,i))}
  }
  function repeatLabel(rule){return ({daily:'Hver dag',weekdays:'Hverdage (mandag–fredag)',weekly:'Hver uge (én dag)',biweekly:'Hver anden uge (én dag)',once_week:'Én hel uge',weekly_window:'Hver uge (hele ugen)',biweekly_window:'Hver anden uge (hele ugen)'})[rule]||''}
  function renderTasks(){
    var displayedDay=dayString(S.focus),root=$('taskList');root.replaceChildren();
    var tasks=S.tasks.filter(function(t){return !S.filter||t.assigned_to===S.filter}).sort(function(a,b){return Number(a.done)-Number(b.done)});
    var today=dayString(S.focus)===window.FamilyHubPlannerDates.today();
    $('showDayTasksBtn').textContent=today?'Se alle dagens opgaver':'Se alle opgaver denne dag';
    $('showDayTasksBtn').setAttribute('aria-label','Se alle opgaver for '+formatDate(S.focus,{weekday:'long',day:'numeric',month:'long'}));
    $('taskPreviewCount').textContent=tasks.length>4?'Viser 4 af '+tasks.length+' opgaver.':'';
    tasks=tasks.slice(0,4);
    if(!tasks.length){root.appendChild(el('p',{'class':'empty-state'},S.filter?'Ingen opgaver til '+nameOf(S.filter)+' på denne dag. Vælg Alle for hele familien.':'Ingen opgaver på denne dag. Tryk “+ Opgave” for at oprette en.'));return}
    tasks.forEach(function(t){var row=el('div',{'class':'task-row'});row.style.borderLeft='4px solid '+colorOf(t.assigned_to);row.style.paddingLeft='9px';var check=el('input',{type:'checkbox','aria-label':'Fuldfør '+t.title});check.checked=t.done;check.disabled=t.followup_status==='excused'||t.followup_status==='superseded';check.addEventListener('change',async function(){try{await api('/api/tasks/'+t.id+'/toggle','POST',{day:displayedDay,done:check.checked});load()}catch(e){check.checked=!check.checked;alert(e.message)}});row.appendChild(check);
      var text=el('div',{'class':'task-text'});var title=el('strong',{'class':t.done?'strike':''},t.title);text.appendChild(title);var meta=el('small');var owner=el('span',{'class':'task-person-label'},t.assigned_to?nameOf(t.assigned_to):'Fælles');owner.style.backgroundColor=tint(colorOf(t.assigned_to),0.13);owner.style.color=colorOf(t.assigned_to);meta.appendChild(owner);if(repeatLabel(t.repeat_rule))meta.appendChild(document.createTextNode(' · '+repeatLabel(t.repeat_rule)));text.appendChild(meta);if(typeof followupTools!=='undefined'&&followupTools){var badge=followupTools.badge(t);if(badge)text.appendChild(badge)}row.appendChild(text);
      var edit=el('button',{'class':'text-button','type':'button'},'Redigér');edit.addEventListener('click',function(){openTask(t)});row.appendChild(edit);root.appendChild(row)
    })
  }
  function renderToday(){var root=$('todayList');root.replaceChildren();var es=S.todayEvents.filter(matchesPersonFilter);$('todayDateLabel').textContent=S.todayDate?formatDate(new Date(S.todayDate+'T12:00:00'),{day:'numeric',month:'short'}):'';
    if(!es.length){root.appendChild(el('p',{'class':'empty-state'},'Ingen aftaler i dag.'));return}
    es.sort(function(a,b){return a.start_at.localeCompare(b.start_at)}).slice(0,6).forEach(function(e){var row=el('div',{'class':'activity-row'});var dot=el('span',{'class':'activity-dot'});dot.style.background=colorsOf(e)[0];row.appendChild(dot);var box=el('div');box.appendChild(el('strong',null,e.title));var extra=clock(e.start_at)+'–'+clock(e.end_at);if(e.pickup_by)extra+=' · '+nameOf(e.pickup_by)+' henter';else if(e.person_id)extra+=' · '+nameOf(e.person_id);box.appendChild(el('small',null,extra));row.appendChild(box);root.appendChild(row)})
  }
  function openModal(title,html){$('modalTitle').textContent=title;$('modalBody').innerHTML=html;$('formError').textContent='';show('modal');var first=$('modalBody').querySelector('input:not([type="hidden"])');if(first)first.focus()}
  function closeModal(){hide('modal');$('modalBody').replaceChildren();if(dayRollover)dayRollover.check()}
  function personOptions(selected,emptyText){return '<option value="">'+esc(emptyText||'Ingen')+'</option>'+S.people.map(function(p){return '<option value="'+esc(p.id)+'"'+(selected===p.id?' selected':'')+'>'+esc(p.name)+'</option>'}).join('')}
  function field(label,html){return '<label class="field">'+esc(label)+html+'</label>'}
  async function saveOrError(fn){try{await fn();closeModal();await load();if(S.page==='opgaver')await loadTasksPage()}catch(e){$('formError').textContent=e.message}}
  function eventTimesHTML(e){var times=window.FamilyHubEventTime.details(e);return '<dl class="event-time-details"><dt>Start</dt><dd>'+esc(times.start)+'</dd><dt>Slut</dt><dd>'+esc(times.end)+'</dd></dl><p class="event-time-zone">Dansk tid (Europe/Copenhagen)</p>'}
  function openEvent(e){var editing=!!e;if(e&&e.external){openModal('Kalenderaftale','<p><strong>'+esc(e.title)+'</strong></p>'+eventTimesHTML(e)+'<p>'+esc(e.location)+'</p><p class="muted">Kilde: '+esc(window.FamilyHubPlanningTools.sourceLabel(e))+'. Ekstern kalenderaftale. Redigér den i den oprindelige kalender.</p>');return}
    var start=e?new Date(e.start_at):new Date(S.focus.getFullYear(),S.focus.getMonth(),S.focus.getDate(),15,0),end=e?new Date(e.end_at):new Date(start.getTime()+60*60*1000);
    var html=(editing?eventTimesHTML(e):'')+'<form id="entryForm" class="form-grid">'+field('Titel','<input name="title" maxlength="150" required value="'+esc(e?e.title:'')+'">')+
      field('Start','<input name="start" type="datetime-local" required value="'+esc(dateTimeInput(start))+'">')+
      field('Slut','<input name="end" type="datetime-local" required value="'+esc(dateTimeInput(end))+'">')+
      field('Type','<select name="kind"><option value="aftale">Aftale</option><option value="legeaftale">Legeaftale</option><option value="aktivitet">Aktivitet</option><option value="andet">Andet</option></select>')+
      field('For hvem?','<select name="person_id">'+personOptions(e?e.person_id:'','Hele familien')+'</select>')+
      field('Hvem henter?','<select name="pickup_by">'+personOptions(e?e.pickup_by:'','Ingen')+'</select>')+
      field('Sted','<input name="location" maxlength="200" value="'+esc(e?e.location:'')+'">')+
      field('Bemærkninger','<textarea name="notes" maxlength="2000" rows="3">'+esc(e?e.notes:'')+'</textarea>')+
      '<div class="form-actions">'+(editing?'<button type="button" id="deleteBtn" class="danger">Slet</button>':'')+'<button type="submit" class="primary">Gem aftale</button></div></form>';
    openModal(editing?'Redigér aftale':'Ny aftale',html);$('entryForm').elements.kind.value=e?e.kind:'aftale';
    $('entryForm').addEventListener('submit',function(evt){evt.preventDefault();var form=evt.currentTarget.elements;var s=cleanInput(form.start.value),en=cleanInput(form.end.value);if(!s||!en||new Date(en)<=new Date(s)){$('formError').textContent='Slut skal være efter start.';return}
      saveOrError(function(){return api(editing?'/api/events/'+e.id:'/api/events',editing?'PUT':'POST',{title:form.title.value,start_at:s,end_at:en,kind:form.kind.value,person_id:form.person_id.value,pickup_by:form.pickup_by.value,location:form.location.value,notes:form.notes.value,id:'',external:false})})
    });if(editing)$('deleteBtn').addEventListener('click',function(){if(confirm('Slet denne aftale?'))saveOrError(function(){return api('/api/events/'+e.id,'DELETE')})})
  }
  function templateOptions(){return '<option value="">Vælg en skabelon fra arkivet…</option>'+S.templates.map(function(t){return '<option value="'+esc(t.id)+'">'+esc(t.title)+' · '+esc(repeatLabel(t.repeat_rule)||'En gang')+'</option>'}).join('')}
  async function openTask(t){
    var editing=!!t;
    if(t&&t.rotation_members&&t.rotation_members.length>1){
      openModal('Opgaven indgår i en turnus','<p>'+esc(t.title)+'</p><p>Deltagere: '+esc(t.rotation_members.map(nameOf).join(' / '))+'. Startperson: '+esc(nameOf(t.base_assigned_to||t.assigned_to))+'.</p><p>Brug Quickstart til at ændre deltagere eller startperson fra en ny dato. Vælg hvilke gamle serier der skal stoppes; historikken bevares.</p><button type="button" id="editTurnusBtn" class="primary">Åbn Quickstart</button>');
      $('editTurnusBtn').addEventListener('click',function(){closeModal();location.hash='#indstillinger';if(planningTools)planningTools.openQuickstart()});return;
    }
    try{S.templates=await api('/api/templates')}catch(err){S.templates=[]}
    var html='<form id="entryForm" class="form-grid">'+
      (!editing?'<label class="field field-wide">Fra opgavearkivet<select id="templatePicker" name="template_id">'+templateOptions()+'</select></label>':'')+
      field('Opgave','<input name="title" maxlength="150" required value="'+esc(t?t.title:'')+'">')+
      field('Ansvarlig','<select name="assigned_to">'+personOptions(t?t.assigned_to:'','Fælles')+'</select>')+
      field('Startdato / forfalder','<input name="due_date" type="date" required value="'+esc(t?t.due_date:dayString(S.focus))+'">')+
      field('Gentagelse',repeatSelectHTML())+
      field('Manglende afkrydsning','<select name="followup_policy">'+window.FamilyHubFollowup.policyOptions()+'</select>')+
      '<p class="muted field-wide">Hverdage gentages mandag–fredag og afkrydses for hver dag. En opgave for hele ugen krydses kun af én gang. Vælg startdatoen for at bestemme, hvilke uger den skal gælde.</p>'+
      '<div class="form-actions">'+(editing?'<button type="button" id="deleteBtn" class="danger">Slet</button>':'')+
      '<button type="button" id="saveTemplateBtn" class="minor">Gem i arkiv</button><button type="submit" class="primary">Gem opgave</button></div></form>';
    openModal(editing?'Redigér opgave':'Ny opgave',html);
    var form=$('entryForm').elements;form.repeat_rule.value=t?t.repeat_rule:'none';form.followup_policy.value=t?t.followup_policy||'':'';
    if(!editing)$('templatePicker').addEventListener('change',function(){var selected=S.templates.find(function(x){return x.id===$('templatePicker').value});if(!selected)return;form.title.value=selected.title;form.assigned_to.value=selected.assigned_to;form.repeat_rule.value=selected.repeat_rule;form.followup_policy.value=selected.followup_policy||''});
    function fromForm(){return {id:'',title:form.title.value,assigned_to:form.assigned_to.value,due_date:form.due_date.value,repeat_rule:form.repeat_rule.value,followup_policy:form.followup_policy.value,template_id:editing?t.template_id||'':form.template_id.value,done:false}}
    $('entryForm').addEventListener('submit',function(evt){evt.preventDefault();saveOrError(async function(){await api(editing?'/api/tasks/'+t.id:'/api/tasks',editing?'PUT':'POST',fromForm());if(S.settingsOpen)await refreshSettingsData()})});
    $('saveTemplateBtn').addEventListener('click',async function(){var values=fromForm();try{await api('/api/templates','POST',{id:'',title:values.title,assigned_to:values.assigned_to,repeat_rule:values.repeat_rule,followup_policy:values.followup_policy});S.templates=await api('/api/templates');$('formError').textContent='Gemt i opgavearkivet. Du kan stadig gemme selve opgaven.';if(!editing){var old=$('templatePicker').value;$('templatePicker').innerHTML=templateOptions();$('templatePicker').value=old}}catch(err){$('formError').textContent=err.message}});
    if(editing)$('deleteBtn').addEventListener('click',function(){if(confirm('Slet denne opgave og dens afkrydsninger?'))saveOrError(async function(){await api('/api/tasks/'+t.id,'DELETE');if(S.settingsOpen)await refreshSettingsData()})});
  }
  function repeatSelectHTML(){return '<select name="repeat_rule"><option value="none">En gang (valgt dag)</option><option value="daily">Hver dag</option><option value="weekdays">Hverdage (mandag–fredag)</option><option value="weekly">Hver uge (én dag)</option><option value="biweekly">Hver anden uge (én dag)</option><option value="once_week">Én hel uge</option><option value="weekly_window">Hver uge (hele ugen)</option><option value="biweekly_window">Hver anden uge (hele ugen)</option></select>'}
  async function refreshSettingsData(){
    var data=await Promise.all([api('/api/templates'),api('/api/tasks/all')]);
    S.templates=data[0]||[];S.allTasks=data[1]||[];
    if(S.settingsOpen){renderSettings();if(followupTools){followupTools.refresh();followupTools.policies().catch(function(){})}}
  }
  function openSettingsPage(){location.hash='#indstillinger';syncPage()}
  function closeSettingsPage(){location.hash='#kalender';syncPage()}
  function selectSettingsTab(){S.settingsTab='templates';renderSettings()}
  function renderSettings(){
    var isArchive=true,items=S.templates;
    $('settingsSectionTitle').textContent='Opgavearkiv ('+items.length+')';
    $('settingsDescription').textContent='Genbrug en skabelon fra + Opgave. Arkivet er ikke aktive opgaver.';
    $('settingsAddBtn').textContent='+ Ny skabelon';
    var term=$('settingsSearch').value.toLocaleLowerCase('da-DK').trim(),filtered=items.filter(function(t){return (t.title+' '+nameOf(t.assigned_to)+' '+repeatLabel(t.repeat_rule)).toLocaleLowerCase('da-DK').indexOf(term)!==-1});
    var root=$('settingsList');root.replaceChildren();
    if(!filtered.length){root.appendChild(el('p',{'class':'empty-state'},term?'Ingen opgaver matcher din søgning.':isArchive?'Arkivet er tomt. Tilføj din første skabelon.':'Ingen opgaver oprettet endnu.'));return}
    filtered.forEach(function(t){
      var row=el('div',{'class':'settings-item'});
      var dot=el('i',{'class':'dot'});dot.style.background=colorOf(t.assigned_to);
      var txt=el('div',{'class':'settings-item-info'});
      txt.appendChild(el('strong',null,t.title));
      txt.appendChild(el('small',null,(t.assigned_to?nameOf(t.assigned_to):'Fælles')+' · '+(repeatLabel(t.repeat_rule)||'En gang')+(!isArchive?' · Fra '+t.due_date.split('-').reverse().join('.'):'')));
      var actions=el('div',{'class':'settings-item-actions'});
      var edit=el('button',{'class':'text-button','type':'button'},'Redigér');edit.addEventListener('click',function(){if(isArchive)openTemplate(t);else openTask(t)});actions.appendChild(edit);
      var del=el('button',{'class':'text-button settings-delete','type':'button'},'Slet');del.addEventListener('click',async function(){if(!confirm('Slet '+(isArchive?'skabelonen':'opgaven')+' "'+t.title+'"?'+(isArchive?' Eksisterende opgaver påvirkes ikke.':' Tilhørende afkrydsninger slettes også.')))return;try{await api(isArchive?'/api/templates/'+t.id:'/api/tasks/'+t.id,'DELETE');await refreshSettingsData();await load()}catch(e){alert(e.message)}});actions.appendChild(del);
      row.appendChild(dot);row.appendChild(txt);row.appendChild(actions);root.appendChild(row);
    });
  }

  // Navigation uses URL fragments so the browser's Back button and the title work.
  function syncPage(){
    if(!S.csrf)return;
    var page=(location.hash||'#kalender').substring(1).toLowerCase();
    if(['kalender','opgaver','statistik','indstillinger'].indexOf(page)===-1)page='kalender';
    S.page=page;
    S.settingsOpen=page==='indstillinger';
    ['dashboardView','tasksPage','statisticsPage','settingsPage'].forEach(function(id){
      var desired={dashboardView:'kalender',tasksPage:'opgaver',statisticsPage:'statistik',settingsPage:'indstillinger'}[id];
      if(page===desired)show(id);else hide(id);
    });
    document.querySelectorAll('.main-tab').forEach(function(link){
      var active=link.getAttribute('data-page')===page;
      link.classList.toggle('active',active);
      if(active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
    });
    if(page==='statistik')renderStatistics();
    if(page==='opgaver')loadTasksPage().catch(function(err){$('tasksPageList').replaceChildren(el('p',{'class':'error'},'Kunne ikke hente opgaver: '+err.message))});
    if(page==='indstillinger'){if(tabletTools)tabletTools.refresh();if(planningTools)planningTools.refresh();refreshSettingsData().catch(function(err){$('settingsList').replaceChildren(el('p',{'class':'error'},'Kunne ikke hente arkivet: '+err.message))});loadCalendarOwners();renderAccountSettings();loadAISettings();loadDirectCalendars();loadEmailSettings();loadPushSettings()}
  }
  // Open the complete checklist for the day shown on the home page, not every task series.
  function openDayTasks(){
    S.taskPeriod='today';
    S.taskFocus=new Date(S.focus.getTime());
    S.taskFilter=S.filter;
    S.taskStatus='all';
    if(location.hash==='#opgaver')syncPage();else location.hash='#opgaver';
  }
  function selectTaskPeriod(period){
    if(['today','week','all'].indexOf(period)===-1)return Promise.resolve();
    S.taskPeriod=period;
    if(period==='today')S.taskFocus=familyToday();
    S.taskStatus=period==='today'?'all':'open';
    return loadTasksPage();
  }
  function taskWeekStart(){return dayString(startWeek(S.taskFocus))}
  async function loadTasksPage(){
    if(S.page!=='opgaver')return;
    var token=++S.taskLoading,all=S.taskPeriod==='all';
    var data=await api(all?'/api/tasks/all':'/api/tasks/week?start='+encodeURIComponent(taskWeekStart()));
    // A slow response from another day/period must not replace the current checklist.
    if(token!==S.taskLoading||S.page!=='opgaver')return;
    if(all)S.allTasks=data||[];else S.weekEntries=data.entries||[];
    renderTasksPage();
  }
  function renderTaskPeopleFilters(){
    var root=$('taskPeopleFilters');root.replaceChildren();
    var all=el('button',{'type':'button','class':'chip'+(!S.taskFilter?' selected':'')},'Alle');
    all.setAttribute('data-person-id','');all.setAttribute('aria-label','Alle');all.addEventListener('click',function(){S.taskFilter='';renderTasksPage()});root.appendChild(all);
    S.people.forEach(function(p){
      var chip=el('button',{'type':'button','class':'chip'+(S.taskFilter===p.id?' selected':'')});
      chip.setAttribute('data-person-id',p.id);chip.setAttribute('aria-label',p.name);var dot=el('i',{'class':'dot'});dot.style.background=p.color;chip.appendChild(dot);
      chip.appendChild(document.createTextNode(p.name));
      chip.addEventListener('click',function(){S.taskFilter=S.taskFilter===p.id?'':p.id;renderTasksPage()});
      root.appendChild(chip);
    });
  }
  function renderStatistics(){
    var root=$('statisticsPeopleFilters');root.replaceChildren();
    if(S.statsFilter&&!member(S.statsFilter))S.statsFilter='';
    [{id:'',name:'Alle'}].concat(S.people).forEach(function(person){
      var b=el('button',{'type':'button','class':'chip'+(S.statsFilter===person.id?' selected':''),'data-person-id':person.id,'aria-label':person.name,'aria-pressed':String(S.statsFilter===person.id)});
      if(person.id){var dot=el('i',{'class':'dot','aria-hidden':'true'});dot.style.background=person.color;b.appendChild(dot)}
      b.appendChild(document.createTextNode(person.name));
      b.addEventListener('click',function(){S.statsFilter=person.id;renderStatistics()});root.appendChild(b);
    });
    if(statusTools)statusTools.render();
  }
  function taskDisplayDate(day){return formatDate(new Date(day+'T12:00:00'),{weekday:'short',day:'numeric',month:'short'})}
  function renderTasksPage(){
    if(typeof followupTools!=='undefined'&&followupTools)followupTools.render();
    var period=S.taskPeriod,all=period==='all';
    document.querySelectorAll('[data-period]').forEach(function(b){b.classList.toggle('active',b.getAttribute('data-period')===period)});
    document.querySelectorAll('[data-status]').forEach(function(b){b.classList.toggle('active',b.getAttribute('data-status')===S.taskStatus)});
    $('tasksDateNavigation').classList.toggle('hidden',all);
    $('taskStatusFilters').classList.toggle('hidden',all);
    renderTaskPeopleFilters();if(statusTools)statusTools.render();
    var entries=all?S.allTasks.slice():S.weekEntries.slice();
    if(period==='today')entries=entries.filter(function(t){return t.day===dayString(S.taskFocus)});
    if(period==='week'){
      var seen={};
      entries=entries.filter(function(t){
        var span=['once_week','weekly_window','biweekly_window'].indexOf(t.repeat_rule)!==-1;
        if(!span)return true;
        var key=t.id+':'+(t.occurrence_key||'');if(seen[key])return false;
        seen[key]=true;return true;
      });
    }
    if(all)entries=entries.filter(function(t){return !t.inactive_from||t.inactive_from>window.FamilyHubPlannerDates.today()});
    if(S.taskFilter)entries=entries.filter(function(t){return t.assigned_to===S.taskFilter});
    if(!all&&S.taskStatus!=='all')entries=entries.filter(function(t){return S.taskStatus==='done'?t.done:!t.done&&t.followup_status!=='excused'&&t.followup_status!=='superseded'});
    entries.sort(function(a,b){
      var da=all?a.due_date:a.day,db=all?b.due_date:b.day;
      return da.localeCompare(db)||a.title.localeCompare(b.title,'da');
    });
    var title=all?'Alle opgaver':period==='today'?
      (dayString(S.taskFocus)===window.FamilyHubPlannerDates.today()?'Dagens opgaver · ':'Opgaver ')+formatDate(S.taskFocus,{day:'numeric',month:'long'}):
      'Ugeoverblik · '+formatDate(startWeek(S.taskFocus),{day:'numeric',month:'short'})+' – '+formatDate(addDays(startWeek(S.taskFocus),6),{day:'numeric',month:'short'});
    $('tasksPeriodTitle').textContent=title;
    $('tasksCount').textContent=entries.length+' '+(entries.length===1?'opgave':'opgaver');
    var root=$('tasksPageList');root.replaceChildren();
    if(!entries.length){
      root.appendChild(el('p',{'class':'empty-state'},'Ingen opgaver med de valgte filtre.'));
      return;
    }
    entries.forEach(function(t){
      var card=el('article',{'class':'task-page-card'});
      var ownerColor=colorOf(t.assigned_to);
      var stripe=el('span',{'class':'task-page-stripe'});stripe.style.background=ownerColor;card.appendChild(stripe);
      if(!all){
        var check=el('input',{'type':'checkbox','aria-label':'Fuldfør '+t.title});check.checked=!!t.done;check.disabled=t.followup_status==='excused'||t.followup_status==='superseded';
        check.addEventListener('change',async function(){
          check.disabled=true;
          try{
            await api('/api/tasks/'+t.id+'/toggle','POST',{day:t.day,done:check.checked});
            await Promise.all([load(),loadTasksPage()]);
          }catch(e){check.checked=!check.checked;alert(e.message)}
          check.disabled=false;
        });card.appendChild(check);
      }
      var content=el('div',{'class':'task-page-content'});
      var titleNode=el('strong',{'class':!all&&t.done?'strike':''},t.title);content.appendChild(titleNode);
      var meta=el('div',{'class':'task-page-meta'});
      var person=el('span',{'class':'task-owner'},t.assigned_to?nameOf(t.assigned_to):'Fælles');
      person.style.backgroundColor=tint(ownerColor,0.13);person.style.color=ownerColor;
      meta.appendChild(person);
      if(t.repeat_rule!=='none')meta.appendChild(el('span',{'class':'task-repetition'},repeatLabel(t.repeat_rule)));
      if(t.rotation_members&&t.rotation_members.length>1)meta.appendChild(el('span',{'class':'task-repetition'},'Fælles turnus: '+t.rotation_members.map(nameOf).join(' / ')));
      if(t.inactive_from)meta.appendChild(el('span',{'class':'task-date'},'Stopper fra '+t.inactive_from));
      if(all)meta.appendChild(el('span',{'class':'task-date'},'Fra '+t.due_date.split('-').reverse().join('.')));
      else if(period==='week'){
        var isWhole=['once_week','weekly_window','biweekly_window'].indexOf(t.repeat_rule)!==-1;
        meta.appendChild(el('span',{'class':'task-date'},isWhole?('Ugeopgave'+(t.occurrence_key?' · fra '+taskDisplayDate(t.occurrence_key):'')):taskDisplayDate(t.day)));
      }
      content.appendChild(meta);if(typeof followupTools!=='undefined'&&followupTools){var badge=followupTools.badge(t);if(badge)content.appendChild(badge)}card.appendChild(content);
      var edit=el('button',{'class':'text-button task-edit','type':'button'},'Redigér');
      edit.addEventListener('click',function(){openTask(t)});card.appendChild(edit);
      if(all){
        var del=el('button',{'class':'text-button settings-delete','type':'button'},'Slet');
        del.addEventListener('click',async function(){
          if(!confirm('Slet opgaven "'+t.title+'" og dens afkrydsninger?'))return;
          try{await api('/api/tasks/'+t.id,'DELETE');await load();await loadTasksPage()}catch(e){alert(e.message)}
        });card.appendChild(del);
      }
      root.appendChild(card);
    });
  }

  var plannerDraft=null;
  // Keep the receipt beside the planner in Settings. Open the saved week only
  // when requested, without replacing the ordinary daily-task shortcut.
  function showSavedPlannerPlan(saved,draft){
    var startDate=saved.start_date||draft.start_date;
    closeModal();
    $('plannerStatus').textContent=(saved.reused?'Planen var allerede gemt; ingen nye kopier: ':'Opgaveplan gemt: ')+saved.created+' opgaver fra '+startDate+'.';
    var link=$('plannerViewPlanLink');
    link.onclick=function(){
      S.taskFocus=new Date(startDate+'T12:00:00');
      S.taskPeriod='week';
      S.taskFilter='';
      S.taskStatus='all';
      if(location.hash==='#opgaver')syncPage();
    };
    show('plannerViewPlanLink');
    if(window.FamilyHubSettings)window.FamilyHubSettings.reveal($('plannerStatus'));
    $('plannerStatus').scrollIntoView({block:'nearest'});
  }
  async function openPlanner(){
    try{S.templates=await api('/api/templates')}catch(e){$('plannerStatus').textContent=e.message;return}
    if(!S.people.length||!S.templates.length){$('plannerStatus').textContent='Opret familiemedlemmer og tilføj opgaver til arkivet først.';return}
    plannerDraft=null;
    var html='<form id="plannerForm" class="form-grid">'+
      '<div class="field field-wide"><strong>Hvilke børn skal dele opgaverne?</strong><div id="plannerPeople" class="planner-checks"></div></div>'+
      field('Hvornår skal planen starte?','<input id="plannerStartDate" name="start_date" type="date" aria-describedby="plannerStartHint" required>')+
      '<div class="field field-wide"><div class="ai-actions"><button type="button" class="minor" data-planner-start="today">I dag</button><button type="button" class="minor" data-planner-start="tomorrow">I morgen</button><button type="button" class="minor" data-planner-start="monday">Næste mandag</button></div><p id="plannerStartHint" class="muted" role="status"></p></div>'+
      field('Hvor tit skal opgaverne byttes?','<select name="rotate_weeks"><option value="1">Hver uge</option><option value="2">Hver anden uge</option><option value="4">Hver fjerde uge</option><option value="0">Ingen automatisk rotation</option></select>')+
      '<div class="field field-wide"><strong>Vælg opgaver og hyppighed</strong><p class="muted">Ret belastningspoint og minutter i Opgavearkiv. Hyppighed gælder antal gange pr. uge.</p><div id="plannerChoices" class="planner-checks"></div></div>'+
      '<div class="field field-wide"><strong>Valgfri ønsker og begrænsninger</strong><div id="plannerPrefs"></div></div>'+
      '<div class="form-actions"><button type="submit" class="primary">Beregn retfærdig fordeling</button></div></form><div id="plannerPreview" class="planner-preview"></div>';
    openModal('AI Opgaveplanlægger',html);
    var dates=window.FamilyHubPlannerDates,startField=$('plannerForm').elements.start_date;
    startField.value=dates.today();
    function updateStartHint(){
      var value=startField.value;
      if(!value){$('plannerStartHint').textContent='Vælg en startdato.';return}
      $('plannerStartHint').textContent='Opgaver starter tidligst '+formatDate(new Date(value+'T12:00:00'),{weekday:'long',day:'numeric',month:'long',year:'numeric'})+'. Den første uge kan være kortere. Opgavebytte følger den valgte ugestart.'+(value<dates.today()?' Datoen ligger før i dag; opgaver kan blive forfaldne.':'');
    }
    document.querySelectorAll('[data-planner-start]').forEach(function(button){button.addEventListener('click',function(){
      startField.value=dates.shortcut(button.getAttribute('data-planner-start'),dates.today());
      startField.dispatchEvent(new Event('change',{bubbles:true}));
    })});
    startField.addEventListener('input',updateStartHint);
    startField.addEventListener('change',updateStartHint);
    updateStartHint();
    S.people.forEach(function(p,i){
      var line=el('label',{'class':'planner-choice'}),check=el('input',{'type':'checkbox','data-person':p.id});
      check.checked=i<2;line.appendChild(check);line.appendChild(el('span',null,p.name));$('plannerPeople').appendChild(line);
      var box=el('div',{'class':'planner-pref'});box.appendChild(el('strong',null,p.name));
      var prefer=el('select',{'data-prefer':p.id}),avoid=el('select',{'data-avoid':p.id});
      [prefer,avoid].forEach(function(select){select.appendChild(el('option',{value:''},select===prefer?'Ønsker (valgfrit)':'Undgå helst (valgfrit)'));S.templates.forEach(function(t){select.appendChild(el('option',{value:t.id},t.title))})});
      box.appendChild(prefer);box.appendChild(avoid);$('plannerPrefs').appendChild(box);
    });
    S.templates.forEach(function(t){
      var row=el('label',{'class':'planner-choice'});
      var check=el('input',{'type':'checkbox','data-template':t.id});check.checked=true;
      var name=el('span',null,t.title+' · '+(t.points||3)+' point · '+(t.minutes||15)+' min.');
      var count=el('input',{'type':'number','min':'1','max':'7','data-times':t.id,'aria-label':'Antal gange om ugen for '+t.title});count.value=t.times_per_week||1;
      row.appendChild(check);row.appendChild(name);row.appendChild(count);$('plannerChoices').appendChild(row);
    });
    $('plannerForm').addEventListener('submit',async function(event){
      event.preventDefault();$('formError').textContent='';$('plannerPreview').replaceChildren();
      var people=Array.from(document.querySelectorAll('[data-person]:checked')).map(function(e){return e.getAttribute('data-person')});
      var choices=Array.from(document.querySelectorAll('[data-template]:checked')).map(function(e){var id=e.getAttribute('data-template');return {template_id:id,times_per_week:Number(document.querySelector('[data-times="'+id+'"]').value)}});
      var preferences={},avoid={};
      people.forEach(function(id){var p=document.querySelector('[data-prefer="'+id+'"]').value,a=document.querySelector('[data-avoid="'+id+'"]').value;preferences[id]=p?[p]:[];avoid[id]=a?[a]:[]});
      plannerDraft={people:people,choices:choices,start_date:$('plannerForm').elements.start_date.value,rotate_weeks:Number($('plannerForm').elements.rotate_weeks.value),preferences:preferences,avoid:avoid,week_start:S.weekStart,request_id:planningTools.requestID()};
      try{
        var draft=plannerDraft;
        var preview=await api('/api/planner/preview','POST',draft),root=$('plannerPreview');
        if(plannerDraft!==draft||!root)return;
        draft.preview_hash=preview.preview_hash;
        draft.week_start=preview.week_start;
        var approval=planningTools.approvalControls(root,preview,draft.start_date);
        root.appendChild(el('h3',null,'Forslag til opgaveplan'));
        root.appendChild(el('p',{'class':'planner-start-summary'},'Planen starter '+formatDate(new Date(preview.start_date+'T12:00:00'),{weekday:'long',day:'numeric',month:'long',year:'numeric'})+'. Ingen opgaver er aktive før denne dato.'));
        if(preview.first_rotation_date)root.appendChild(el('p',{'class':'muted'},'Første opgavebytte: '+formatDate(new Date(preview.first_rotation_date+'T12:00:00'),{weekday:'long',day:'numeric',month:'long',year:'numeric'})+'.'));
        if(preview.warning)root.appendChild(el('p',{'class':'warning'},preview.warning));
        if(preview.first_week_totals)root.appendChild(el('p',{'class':'muted'},'Første uge ('+preview.start_date+' til '+preview.first_week_end+'): '+people.map(function(id){return nameOf(id)+': '+preview.first_week_totals[id]+' point / '+preview.first_week_minutes[id]+' min.'}).join(' | ')));
        preview.assignments.forEach(function(a){root.appendChild(el('p',null,nameOf(a.person_id)+' · '+a.title+' · '+a.points+' point · '+a.due_date))});
        var summary=el('p',{'class':'muted'},people.map(function(id){return nameOf(id)+': '+preview.totals[id]+' point / '+preview.minutes[id]+' min. i en fuld uge'+(draft.rotate_weeks?' (efter skift: '+preview.next_totals[id]+' point)':'')}).join(' | '));root.appendChild(summary);
        var aiButton=el('button',{'type':'button','class':'minor'},'Få AI-vurdering af fordelingen');root.appendChild(aiButton);
        var aiResult=el('p',{'class':'muted'});root.appendChild(aiResult);
        aiButton.addEventListener('click',async function(){
          aiButton.disabled=true;aiResult.textContent='AI analyserer fordelingen…';
          try{var advice=await api('/api/planner/advice','POST',draft);aiResult.textContent=advice.text}
          catch(e){aiResult.textContent='AI kunne ikke kontaktes: '+e.message+'. Planen kan stadig gemmes.'}
          aiButton.disabled=false;
        });
        var saveStatus=el('p',{'class':'planner-save-status','role':'status','aria-live':'polite'});
        root.appendChild(saveStatus);
        var button=el('button',{'type':'button','class':'primary'},'Godkend og gem opgaveplan');root.appendChild(button);
        button.addEventListener('click',async function(){
          if(plannerDraft!==draft){saveStatus.textContent='Beregn planen igen, før du gemmer.';saveStatus.classList.add('error');return}
          button.disabled=true;
          button.textContent='Gemmer opgaveplan…';
          saveStatus.classList.remove('error');
          saveStatus.textContent='Gemmer opgaverne i FamilieHub…';
          var saved;
          try{
            Object.assign(draft,approval());
            saved=await api('/api/planner/apply','POST',draft);
            if(!saved||saved.ok!==true||!(saved.created>0))throw new Error('FamilieHub bekræftede ikke, at opgaverne blev oprettet.');
          }catch(e){
            saveStatus.textContent='Kunne ikke gemme opgaveplanen: '+e.message;
            saveStatus.classList.add('error');
            saveStatus.scrollIntoView({block:'nearest'});
            button.textContent='Prøv at gemme igen';
            button.disabled=false;
            return;
          }
          showSavedPlannerPlan(saved,draft);
          await load();
        });
      }catch(e){$('formError').textContent=e.message}
    });
    // Invalidate a previously calculated preview when any input changes.
    function invalidatePlannerPreview(){
      if(!plannerDraft)return;
      plannerDraft=null;
      $('plannerPreview').replaceChildren();
      $('formError').textContent='Indstillingerne er ændret. Beregn planen igen for at godkende den.';
    }
    $('plannerForm').addEventListener('input',invalidatePlannerPreview);
    $('plannerForm').addEventListener('change',invalidatePlannerPreview);
  }
  $('plannerOpenBtn').addEventListener('click',openPlanner);
  $('plannerSeedBtn').addEventListener('click',async function(){
    if(!confirm('Tilføj manglende standardopgaver til Opgavearkiv? Eksisterende skabeloner bevares.'))return;
    try{var result=await api('/api/planner/seed','POST',{});$('plannerStatus').textContent=result.created+' nye skabeloner tilføjet. Åbn planlæggeren for at vælge dem.';await refreshSettingsData()}catch(e){$('plannerStatus').textContent=e.message}
  });

  function openTemplate(t){
    var editing=!!t;
    var html='<form id="entryForm" class="form-grid">'+field('Opgave','<input name="title" maxlength="150" required value="'+esc(t?t.title:'')+'">')+
      field('Foreslået ansvarlig','<select name="assigned_to">'+personOptions(t?t.assigned_to:'','Fælles / vælg senere')+'</select>')+
      field('Gentagelse',repeatSelectHTML())+
      field('Ved manglende afkrydsning','<select name="followup_policy">'+window.FamilyHubFollowup.policyOptions()+'</select>')+
      field('Kategori','<input name="category" maxlength="40" value="'+esc(t?t.category:'Diverse')+'">')+
      field('Tid pr. gang (minutter)','<input name="minutes" type="number" min="1" max="240" value="'+esc(t?t.minutes:15)+'">')+
      field('Belastningspoint','<input name="points" type="number" min="1" max="20" value="'+esc(t?t.points:3)+'">')+
      field('Gange pr. uge','<input name="times_per_week" type="number" min="1" max="7" value="'+esc(t?t.times_per_week:1)+'">')+
      '<p class="muted field-wide">Skabeloner opretter ikke automatisk opgaver. Vælg dem under + Opgave og angiv startdato.</p>'+
      '<div class="form-actions"><button type="submit" class="primary">Gem skabelon</button></div></form>';
    openModal(editing?'Redigér skabelon':'Ny skabelon',html);$('entryForm').elements.repeat_rule.value=t?t.repeat_rule:'none';$('entryForm').elements.followup_policy.value=t?t.followup_policy||'':'';
    $('entryForm').addEventListener('submit',function(evt){evt.preventDefault();var f=evt.currentTarget.elements;saveOrError(async function(){await api(editing?'/api/templates/'+t.id:'/api/templates',editing?'PUT':'POST',{id:'',title:f.title.value,assigned_to:f.assigned_to.value,repeat_rule:f.repeat_rule.value,category:f.category.value,minutes:Number(f.minutes.value),points:Number(f.points.value),times_per_week:Number(f.times_per_week.value),followup_policy:f.followup_policy.value});await refreshSettingsData()})});
  }
  function openPeople(){var html='<p class="muted">Tilføj familiemedlemmer. Push er valgfri: find telefonens <code>notify.mobile_app_...</code> under HA → Udviklerværktøjer → Handlinger. Indtast kun <code>mobile_app_...</code>. En <code>device_tracker.*</code> kan ikke sende push.</p><div id="personRows"></div><button id="newPersonBtn" class="primary wide">+ Familiemedlem</button>';openModal('Familiemedlemmer',html);var root=$('personRows');S.people.forEach(function(p){var row=el('div',{'class':'person-row'});var dot=el('i',{'class':'dot'});dot.style.background=p.color;row.appendChild(dot);row.appendChild(el('strong',null,p.name));var b=el('button',{'class':'text-button'},'Redigér');b.addEventListener('click',function(){openPerson(p)});row.appendChild(b);root.appendChild(row)});$('newPersonBtn').addEventListener('click',function(){openPerson()})}
  function openPerson(p){var editing=!!p;var html='<form id="entryForm" class="form-grid">'+field('Navn','<input name="name" maxlength="60" required value="'+esc(p?p.name:'')+'">')+field('Farve','<input name="color" type="color" value="'+esc(p?p.color:'#2a8390')+'">')+field('HA notify-service (valgfri)','<input name="notify_service" placeholder="mobile_app_xxx" value="'+esc(p?p.notify_service:'')+'">')+
   '<div class="form-actions">'+(editing?'<button id="deleteBtn" type="button" class="danger">Slet</button>':'')+(editing&&p.notify_service?'<button id="testBtn" type="button" class="minor">Test push</button>':'')+'<button type="submit" class="primary">Gem</button></div></form>';
   openModal(editing?'Redigér person':'Tilføj person',html);$('entryForm').addEventListener('submit',function(evt){evt.preventDefault();var f=evt.currentTarget.elements;saveOrError(function(){return api(editing?'/api/people/'+p.id:'/api/people',editing?'PUT':'POST',{id:'',name:f.name.value,color:f.color.value,notify_service:f.notify_service.value,position:0})})});
   if(editing){$('deleteBtn').addEventListener('click',function(){if(confirm('Slet '+p.name+'? Opgaver og aftaler beholder deres historik.'))saveOrError(function(){return api('/api/people/'+p.id,'DELETE')})});if(p.notify_service)$('testBtn').addEventListener('click',async function(){try{await api('/api/notifications/test','POST',{person_id:p.id});$('formError').textContent='Testnotifikation sendt.'}catch(e){$('formError').textContent=e.message}})}
  }
  async function settings(){var status;try{status=await api('/api/integrations')}catch(e){alert(e.message);return}var calendarText=!status.calendar_entities.length?'Ingen kalendere valgt':status.calendar_ok?'Kalenderadgang OK':status.calendar_error||'Ingen kalendertest';openModal('Integrationer','<div class="integration-list"><p><strong>Home Assistant API:</strong> '+(status.ha_online?'Forbundet':status.ha_configured?'Kan ikke forbindes':'Ikke konfigureret')+'</p>'+(status.ha_error?'<p class="error">'+esc(status.ha_error)+'</p>':'')+'<p><strong>HA-kalendere:</strong> '+esc(status.calendar_entities.join(', ')||'Ingen')+'</p><p><strong>Kalendertest:</strong> '+esc(calendarText)+'</p><p class="muted">Konfigurér HA_URL, HA_TOKEN og HA_CALENDARS under Yggdrasil → FamilieHub → Settings. Genstart FamilieHub for at indlæse ændringer. Kalender-entity-id starter med calendar. Ingen tokens vises her.</p></div>')}
  var loginWait=window.FamilyHubLoginWait.install($('loginForm').querySelector('button[type="submit"]'),$('loginWait'));
  $('username').addEventListener('input',function(){loginWait.clear()});
  $('loginForm').addEventListener('submit',async function(ev){
    ev.preventDefault();if(loginWait.blocked())return;loginWait.busy(true);$('loginError').textContent='';
    try{var d=await api('/api/login','POST',{username:$('username').value.trim(),password:$('password').value});S.csrf=d.csrf;S.account=d.account||{role:'admin',username:'Administrator'};$('password').value='';hide('login');show('app');await load();syncPage();listen();scheduleSaver()}
    catch(e){$('loginError').textContent=e.message;if(e.status===429)loginWait.start(e.retryAfter)}finally{loginWait.busy(false)}
  });
  $('logoutBtn').addEventListener('click',async function(){try{await api('/api/logout','POST',{})}catch(e){}if(S.socket)S.socket.close();S.csrf='';S.account=null;if(followupTools)followupTools.clear();hideSaver();scheduleSaver();hide('app');show('login')});
  $('dayBtn').addEventListener('click',function(){setView('day')});$('weekBtn').addEventListener('click',function(){setView('week')});
  $('prevBtn').addEventListener('click',function(){navigate(-1)});$('nextBtn').addEventListener('click',function(){navigate(1)});$('todayBtn').addEventListener('click',function(){S.focus=familyToday();load()});
  $('addEventBtn').addEventListener('click',function(){openEvent()});$('addTaskBtn').addEventListener('click',function(){openTask()});$('settingsPeopleBtn').addEventListener('click',openPeople);$('settingsHABtn').addEventListener('click',settings);$('settingsBtn').addEventListener('click',function(){location.hash='#indstillinger'});
  $('settingsAddBtn').addEventListener('click',function(){openTemplate()});
  $('settingsSearch').addEventListener('input',renderSettings);
  $('showDayTasksBtn').addEventListener('click',openDayTasks);
  $('tasksAddBtn').addEventListener('click',function(){openTask()});
  document.querySelectorAll('[data-period]').forEach(function(button){button.addEventListener('click',function(){selectTaskPeriod(button.getAttribute('data-period')).catch(function(err){$('tasksPageList').replaceChildren(el('p',{'class':'error'},err.message))})})});
  document.querySelectorAll('[data-status]').forEach(function(button){button.addEventListener('click',function(){S.taskStatus=button.getAttribute('data-status');renderTasksPage()})});
  $('tasksPrevBtn').addEventListener('click',function(){S.taskFocus=addDays(S.taskFocus,S.taskPeriod==='week'?-7:-1);loadTasksPage()});
  $('tasksNextBtn').addEventListener('click',function(){S.taskFocus=addDays(S.taskFocus,S.taskPeriod==='week'?7:1);loadTasksPage()});
  $('tasksCurrentBtn').addEventListener('click',function(){selectTaskPeriod('today').catch(function(err){$('tasksPageList').replaceChildren(el('p',{'class':'error'},err.message))})});
  window.addEventListener('hashchange',syncPage);
  $('closeModal').addEventListener('click',closeModal);$('modal').addEventListener('click',function(e){if(e.target.hasAttribute('data-close'))closeModal()});
  document.addEventListener('keydown',function(e){if(e.key==='Escape')closeModal()});
  var touchX=0,touchY=0;$('calendar').addEventListener('touchstart',function(e){if(e.touches.length===1){touchX=e.touches[0].clientX;touchY=e.touches[0].clientY}},{passive:true});
  $('calendar').addEventListener('touchend',function(e){if(e.changedTouches.length!==1||$('modal').classList.contains('hidden')===false)return;var dx=e.changedTouches[0].clientX-touchX,dy=e.changedTouches[0].clientY-touchY;if(window.innerWidth>700&&Math.abs(dx)>70&&Math.abs(dy)<55)navigate(dx<0?1:-1)},{passive:true});
  document.addEventListener('visibilitychange',refreshLiveViews);
  window.addEventListener('pageshow',refreshLiveViews);
  window.addEventListener('online',refreshLiveViews);
  setInterval(refreshLiveViews,60000);

  // The calendar owner is a fallback only: explicit person tags override it.
  async function loadCalendarOwners(){
    var root=$('calendarOwnerList');root.replaceChildren();
    $('calendarOwnerError').textContent='';
    try{
      var entries=await api('/api/calendar-owners');
      if(!entries.length){root.appendChild(el('p',{'class':'muted'},'Ingen HA-kalendere konfigureret. Tilføj calendar.* i Yggdrasil → HA_CALENDARS.'));return}
      entries.forEach(function(item){
        var row=el('div',{'class':'calendar-owner-row'});
        var name=el('div',{'class':'calendar-owner-name'});name.appendChild(el('strong',null,item.entity_id));
        name.appendChild(el('small',null,'Farve fra standardpersonen, medmindre aftalen har #Person-tag'));
        row.appendChild(name);
        var input=el('select',{'aria-label':'Standardperson for '+item.entity_id});
        input.innerHTML=personOptions(item.person_id,'Fælles / neutral farve');
        input.addEventListener('change',async function(){
          input.disabled=true;
          try{
            await api('/api/calendar-owners','PUT',{entity_id:item.entity_id,person_id:input.value});
            item.person_id=input.value;
            $('calendarOwnerError').textContent='Gemt';
            await load();
          }catch(e){input.value=item.person_id;$('calendarOwnerError').textContent=e.message}
          input.disabled=false;
        });
        row.appendChild(input);root.appendChild(row);
      });
    }catch(e){root.appendChild(el('p',{'class':'error'},'Kalenderfarver kunne ikke indlæses: '+e.message))}
  }

  // Each display has independent light/dark and idle-screen preferences.
  var saverRules=window.FamilyHubSaverSchedule;
  var displayPrefs=saverRules.normalize();
  var saverTimer=null,saverVisible=false,saverManual=false,saverLastActivity=Date.now();
  function validClock(value){return saverRules.validClock(value)}
  function saverSettingsStatus(message,error){
    $('saverScheduleStatus').textContent=message;
    $('saverScheduleStatus').classList.toggle('error',!!error);
  }
  function updateSaverSettingsControls(){
    var scheduled=$('saverMode').value==='scheduled';
    ['saverFromField','saverToField'].forEach(function(id){$(id).classList.toggle('hidden',!scheduled)});
    var message=displayPrefs.saverDelay===0?'Automatisk pausesk\u00e6rm er sl\u00e5et fra.':
      'Pausesk\u00e6rm efter '+displayPrefs.saverDelay+' minutters inaktivitet '+
      (displayPrefs.saverMode==='always'?'hele d\u00f8gnet.':'kun kl. '+displayPrefs.saverFrom+'\u2013'+displayPrefs.saverTo+' (dansk tid).');
    saverSettingsStatus(message+' Indstillingerne gemmes automatisk p\u00e5 denne enhed.',false);
  }
  function restoreDisplaySettings(){
    var saved={};
    try{saved=JSON.parse(localStorage.getItem('familiehub-display-v1')||'{}')}catch(e){}
    displayPrefs=saverRules.normalize(saved);
    $('fontChoice').innerHTML=saverRules.fontOptions();$('fontChoice').value=displayPrefs.font;
    document.documentElement.setAttribute('data-font',displayPrefs.font);
    $('themeMode').value=displayPrefs.theme;
    $('nightFrom').value=displayPrefs.nightFrom;
    $('nightTo').value=displayPrefs.nightTo;
    $('saverDelay').value=String(displayPrefs.saverDelay);
    $('saverMode').value=displayPrefs.saverMode;
    $('saverFrom').value=displayPrefs.saverFrom;
    $('saverTo').value=displayPrefs.saverTo;
    updateSaverSettingsControls();applyTheme();scheduleSaver();
  }
  function applyTheme(){
    var dark=displayPrefs.theme==='dark';
    if(displayPrefs.theme==='auto'){
      var now=new Date(),n=now.getHours()*60+now.getMinutes();
      var from=Number(displayPrefs.nightFrom.slice(0,2))*60+Number(displayPrefs.nightFrom.slice(3));
      var to=Number(displayPrefs.nightTo.slice(0,2))*60+Number(displayPrefs.nightTo.slice(3));
      dark=from>to?(n>=from||n<to):(from<to&&n>=from&&n<to);
    }
    document.documentElement.setAttribute('data-theme',dark?'dark':'light');
    var meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.setAttribute('content',dark?'#10181b':'#182d39');
  }
  function saveDisplaySettings(){
    var from=$('saverFrom').value,to=$('saverTo').value,mode=$('saverMode').value;
    if(mode==='scheduled'&&(!validClock(from)||!validClock(to)||from===to)){
      saverSettingsStatus('V\u00e6lg to forskellige, gyldige klokkesl\u00e6t. Brug Hele d\u00f8gnet for ingen tidsbegr\u00e6nsning.',true);return;
    }
    displayPrefs=saverRules.normalize({font:$('fontChoice').value,theme:$('themeMode').value,nightFrom:$('nightFrom').value,
      nightTo:$('nightTo').value,saverDelay:$('saverDelay').value,saverMode:mode,saverFrom:from,saverTo:to});
    updateSaverSettingsControls();
    try{localStorage.setItem('familiehub-display-v1',JSON.stringify(displayPrefs))}catch(e){
      saverSettingsStatus('Indstillingerne virker nu, men browseren kunne ikke gemme dem til n\u00e6ste bes\u00f8g.',true);
    }
    document.documentElement.setAttribute('data-font',displayPrefs.font);
    hideSaver();saverLastActivity=Date.now();applyTheme();scheduleSaver();
  }
  function updateSaver(){
    var now=new Date();
    $('saverClock').textContent=formatDate(now,{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Europe/Copenhagen'});
    $('saverDate').textContent=formatDate(now,{weekday:'long',day:'numeric',month:'long',timeZone:'Europe/Copenhagen'});
    var next=S.todayEvents.filter(function(e){return new Date(e.end_at)>now}).sort(function(a,b){return a.start_at.localeCompare(b.start_at)})[0];
    $('saverNext').textContent=next?next.title+' \u00b7 '+clock(next.start_at):'Ingen flere aftaler i dag';
  }
  function showSaver(manual){
    manual=manual===true;
    if(!S.csrf||document.hidden||!$('login').classList.contains('hidden')||!$('modal').classList.contains('hidden'))return false;
    var now=new Date();
    if(!manual&&(!saverRules.allowed(now,displayPrefs)||now.getTime()-saverLastActivity<displayPrefs.saverDelay*60000))return false;
    saverVisible=true;saverManual=manual;updateSaver();show('screensaver');return true;
  }
  function hideSaver(){
    saverManual=false;
    if(saverVisible){saverVisible=false;hide('screensaver')}
  }
  function scheduleSaver(){
    if(saverTimer!==null)clearTimeout(saverTimer);
    saverTimer=null;
    if(!S.csrf||document.hidden||!$('login').classList.contains('hidden')){hideSaver();return}
    var now=new Date(),allowed=saverRules.allowed(now,displayPrefs);
    // End an automatic screensaver at the end of its window, even without a touch.
    if(saverVisible&&!saverManual&&!allowed)hideSaver();
    if(saverManual||displayPrefs.saverDelay===0)return;
    // Recheck on clock-minute boundaries: allows 20:00 activation, midnight and DST,
    // and a prompt wake-up at 07:00. Rechecks never reset the inactivity deadline.
    var wait=60000-(now.getTime()%60000);
    if(!saverVisible&&allowed){
      var remaining=displayPrefs.saverDelay*60000-Math.max(0,now.getTime()-saverLastActivity);
      if(remaining<=0)showSaver(false);else wait=Math.min(wait,remaining);
    }
    saverTimer=setTimeout(scheduleSaver,Math.max(100,wait));
  }
  function activity(){
    saverLastActivity=Date.now();hideSaver();scheduleSaver();
  }
  ['fontChoice','themeMode','nightFrom','nightTo','saverDelay','saverMode','saverFrom','saverTo'].forEach(function(id){$(id).addEventListener('change',saveDisplaySettings)});
  // Manual preview is explicitly allowed outside automatic hours (also when disabled).
  $('saverPreviewBtn').addEventListener('click',function(){if(showSaver(true))scheduleSaver()});
  $('screensaver').addEventListener('click',activity);
  $('screensaver').addEventListener('touchstart',activity,{passive:true});
  document.addEventListener('keydown',activity);
  document.addEventListener('pointerdown',activity,{passive:true});
  document.addEventListener('wheel',activity,{passive:true});
  // Returning to the tab starts a new idle period; a suspended timer cannot cover it immediately.
  document.addEventListener('visibilitychange',activity);
  setInterval(function(){applyTheme();if(saverVisible)updateSaver()},60000);

  function accountIsAdmin(){return !!S.account&&S.account.role==='admin'}
  function renderAccountSettings(){
    $('accountsAddBtn').classList.toggle('hidden',!accountIsAdmin());
    $('accountsAdmin').classList.toggle('hidden',!accountIsAdmin());
    $('accountSelf').classList.toggle('hidden',accountIsAdmin());
    if(accountIsAdmin()){loadAccounts()}else{
      $('accountSelfInfo').textContent='Du er logget ind som '+(S.account?S.account.username:'medlem')+'. Du kan selv ændre din adgangskode.';
    }
  }
  async function loadAccounts(){
    if(!accountIsAdmin())return;
    var root=$('accountsList');root.replaceChildren();
    try{
      S.accounts=await api('/api/accounts');
      $('accountsError').textContent='';
      if(!S.accounts.length){root.appendChild(el('p',{'class':'empty-state'},'Ingen personlige brugerkonti endnu. Klik + Opret bruger.'));return}
      S.accounts.forEach(function(account){
        var row=el('div',{'class':'settings-item'});
        var color=el('i',{'class':'dot'});color.style.background=colorOf(account.person_id);
        row.appendChild(color);
        var info=el('div',{'class':'settings-item-info'});
        info.appendChild(el('strong',null,account.username));
        info.appendChild(el('small',null,(account.person_id?nameOf(account.person_id):'Intet familiemedlem tilknyttet')+' · '+(account.enabled?'Aktiv':'Deaktiveret')));
        row.appendChild(info);
        var actions=el('div',{'class':'settings-item-actions'});
        var edit=el('button',{'class':'text-button','type':'button'},'Redigér');
        edit.addEventListener('click',function(){openAccountEditor(account)});
        actions.appendChild(edit);
        var reset=el('button',{'class':'text-button','type':'button'},'Nulstil kode');
        reset.addEventListener('click',function(){resetAccountPassword(account)});
        actions.appendChild(reset);
        var del=el('button',{'class':'text-button settings-delete','type':'button'},'Slet');
        del.addEventListener('click',async function(){
          if(!confirm('Slet brugeren '+account.username+'? Familiemedlemmets opgaver og aftaler bliver ikke slettet.'))return;
          try{await api('/api/accounts/'+account.id,'DELETE');await loadAccounts()}catch(err){$('accountsError').textContent=err.message}
        });actions.appendChild(del);
        row.appendChild(actions);root.appendChild(row);
      });
    }catch(e){root.appendChild(el('p',{'class':'error'},'Kunne ikke hente brugere: '+e.message))}
  }
  function openAccountEditor(account){
    if(!accountIsAdmin())return;
    var editing=!!account;
    var html='<form id="entryForm" class="form-grid">'+
      field('Brugernavn','<input name="username" maxlength="32" minlength="3" autocapitalize="none" autocomplete="off" spellcheck="false" required pattern="[A-Za-z][A-Za-z0-9._-]{2,31}" value="'+esc(account?account.username:'')+'" placeholder="fx anton">')+
      field('Familiemedlem','<select name="person_id">'+personOptions(account?account.person_id:'','Vælg familiemedlem (valgfrit)')+'</select>')+
      (!editing?field('Midlertidig adgangskode','<input type="password" name="password" required minlength="12" maxlength="128" autocomplete="new-password">'):'')+
      '<label class="field field-wide account-enabled"><span>Adgang til FamilieHub</span><span><input name="enabled" type="checkbox" '+(!account||account.enabled?'checked':'')+'> Konto aktiv</span></label>'+
      '<p class="muted field-wide">Brugeren kan logge ind fra andre enheder med sit brugernavn og adgangskode. Send adgangskoden privat.</p>'+
      '<div class="form-actions"><button type="submit" class="primary">'+(editing?'Gem bruger':'Opret bruger')+'</button></div></form>';
    openModal(editing?'Redigér bruger':'Opret bruger',html);
    $('entryForm').addEventListener('submit',function(ev){
      ev.preventDefault();
      var f=ev.currentTarget.elements;
      var data={username:f.username.value.trim().toLowerCase(),person_id:f.person_id.value,enabled:f.enabled.checked,password:editing?'':f.password.value};
      saveOrError(async function(){
        await api(editing?'/api/accounts/'+account.id:'/api/accounts',editing?'PUT':'POST',data);
        await loadAccounts();
      });
    });
  }
  function resetAccountPassword(account){
    if(!accountIsAdmin())return;
    openModal('Nulstil adgangskode for '+account.username,
      '<form id="entryForm" class="form-grid">'+field('Ny adgangskode','<input type="password" name="password" required minlength="12" maxlength="128" autocomplete="new-password">')+
      '<p class="muted field-wide">Alle tidligere login-sessioner for '+esc(account.username)+' bliver logget af.</p>'+
      '<div class="form-actions"><button type="submit" class="primary">Gem ny adgangskode</button></div></form>');
    $('entryForm').addEventListener('submit',function(ev){
      ev.preventDefault();
      var pass=ev.currentTarget.elements.password.value;
      saveOrError(function(){return api('/api/accounts/'+account.id+'/password','POST',{password:pass})});
    });
  }
  function changeMyPassword(){
    if(accountIsAdmin()){alert('Administratorens adgangskode ændres i Yggdrasil under APP_PASSWORD.');return}
    openModal('Skift min adgangskode',
      '<form id="entryForm" class="form-grid">'+
      field('Nuværende adgangskode','<input type="password" name="old_password" required autocomplete="current-password">')+
      field('Ny adgangskode','<input type="password" name="new_password" required minlength="12" maxlength="128" autocomplete="new-password">')+
      '<p class="muted field-wide">Når du gemmer, logges du af på alle enheder. Log derefter ind med din nye adgangskode.</p>'+
      '<div class="form-actions"><button type="submit" class="primary">Skift adgangskode</button></div></form>');
    $('entryForm').addEventListener('submit',async function(ev){
      ev.preventDefault();
      var f=ev.currentTarget.elements;
      try{
        await api('/api/account/password','POST',{old_password:f.old_password.value,new_password:f.new_password.value});
        closeModal();
        if(S.socket)S.socket.close();S.socket=null;
        S.csrf='';S.account=null;hideSaver();scheduleSaver();hide('app');show('login');
        $('password').value='';$('loginError').textContent='Adgangskoden er ændret. Log ind igen.';
      }catch(e){$('formError').textContent=e.message}
    });
  }
  $('accountsAddBtn').addEventListener('click',function(){openAccountEditor()});
  $('changeMyPasswordBtn').addEventListener('click',changeMyPassword);

  function aiStatus(message){$('aiConfigStatus').textContent=message}
  function aiShowBaseURL(){
    $('aiBaseField').classList.toggle('hidden',$('aiProvider').value!=='compatible');
  }
  async function loadAISettings(){
    if(!accountIsAdmin()){$('aiSettingsPanel').classList.add('hidden');return}
    $('aiSettingsPanel').classList.remove('hidden');
    try{
      var cfg=await api('/api/ai/config');
      $('aiProvider').value=cfg.provider||'off';
      $('aiModel').value=cfg.model||'';
      $('aiBaseURL').value=cfg.base_url||'';
      $('aiKey').value='';
      $('aiClearKey').checked=false;
      $('aiReminders').checked=!!cfg.reminders_enabled;
      $('aiReminderTime').value=cfg.reminder_time||'18:00';
      aiShowBaseURL();
      aiStatus(cfg.key_set?'API-nøgle er gemt krypteret på serveren.':'Ingen API-nøgle gemt. For lokal Ollama kan nøglefeltet være tomt.');
    }catch(e){aiStatus('Kunne ikke hente AI-indstillinger: '+e.message)}
  }
  $('aiProvider').addEventListener('change',aiShowBaseURL);
  $('aiSaveBtn').addEventListener('click',async function(){
    var b=$('aiSaveBtn');b.disabled=true;aiStatus('Gemmer…');
    try{
      var payload={
        provider:$('aiProvider').value,
        model:$('aiModel').value.trim(),
        base_url:$('aiProvider').value==='compatible'?$('aiBaseURL').value.trim():'',
        api_key:$('aiKey').value,
        clear_key:$('aiClearKey').checked,
        reminders_enabled:$('aiReminders').checked,
        reminder_time:$('aiReminderTime').value
      };
      var cfg=await api('/api/ai/config','PUT',payload);
      $('aiKey').value='';$('aiClearKey').checked=false;
      aiStatus('Gemt. '+(cfg.key_set?'API-nøgle er klar.':'Ingen API-nøgle gemt.')+' Påmindelser: '+(cfg.reminders_enabled?'til':'fra')+'.');
    }catch(e){aiStatus('Kunne ikke gemme: '+e.message)}
    b.disabled=false;
  });
  $('aiTestBtn').addEventListener('click',async function(){
    var b=$('aiTestBtn');b.disabled=true;aiStatus('Tester forbindelsen til AI-udbyderen…');
    try{var d=await api('/api/ai/test','POST',{});aiStatus('Forbindelsen virker: '+d.text)}
    catch(e){aiStatus('Test fejlede: '+e.message)}
    b.disabled=false;
  });
  document.querySelectorAll('[data-ai-mode]').forEach(function(b){
    b.addEventListener('click',async function(){
      var status=$('aiAssistStatus'),result=$('aiAssistResult');
      status.textContent='AI arbejder på forslaget…';result.classList.add('hidden');b.disabled=true;
      try{
        var d=await api('/api/ai/assist','POST',{mode:b.getAttribute('data-ai-mode')});
        result.textContent=d.text;result.classList.remove('hidden');
        status.textContent='AI-forslag – kontrollér selv oplysningerne. Intet er oprettet eller ændret.';
      }catch(e){status.textContent='Kunne ikke hente AI-forslag: '+e.message}
      b.disabled=false;
    });
  });

  async function loadDirectCalendars(){
    var root=$('directCalendarList');root.replaceChildren();
    if(!accountIsAdmin()){$('directCalendarPanel').classList.add('hidden');return}
    $('directCalendarPanel').classList.remove('hidden');
    try{
      var sources=await api('/api/direct-calendars');
      $('directCalendarStatus').textContent=sources.length?sources.length+' kalenderforbindelser':'Ingen direkte kalendere endnu.';
      sources.forEach(function(source){
        var row=el('div',{'class':'settings-item direct-calendar-item'});
        var owner=el('i',{'class':'dot'});owner.style.background=colorOf(source.person_id);row.appendChild(owner);
        var info=el('div',{'class':'settings-item-info'});
        info.appendChild(el('strong',null,source.name));
        var provider={google:'Google Kalender',microsoft:'Microsoft 365 / Outlook',icloud:'iCloud CalDAV',ics:'ICS-abonnement'}[source.provider]||source.provider;
        info.appendChild(el('small',null,provider+' · '+(source.person_id?nameOf(source.person_id):'Fælles')+' · '+(source.connected?'Forbundet':'Afventer forbindelse')));
        row.appendChild(info);
        var buttons=el('div',{'class':'settings-item-actions'});
        if(source.provider==='google'||source.provider==='microsoft'){
          var connect=el('button',{'type':'button','class':'minor'},source.connected?'Forbind igen':'Forbind konto');
          connect.addEventListener('click',async function(){
            connect.disabled=true;
            try{
              var auth=await api('/api/direct-calendars/'+source.id+'/authorize','POST',{});
              window.location.assign(auth.authorization_url);
            }catch(e){$('directCalendarStatus').textContent='OAuth-fejl: '+e.message;connect.disabled=false}
          });
          buttons.appendChild(connect);
        }
        var del=el('button',{'class':'text-button settings-delete','type':'button'},'Fjern');
        del.addEventListener('click',async function(){
          if(!confirm('Fjern kalenderen "'+source.name+'"? Dine opgaver og lokale aftaler bliver ikke slettet.'))return;
          try{await api('/api/direct-calendars/'+source.id,'DELETE');await loadDirectCalendars();await load()}
          catch(e){$('directCalendarStatus').textContent=e.message}
        });
        var test=el('button',{'class':'minor','type':'button'},'Test');
        test.addEventListener('click',async function(){
          test.disabled=true;$('directCalendarStatus').textContent='Tester '+source.name+'…';
          try{
            var v=await api('/api/direct-calendars/'+source.id+'/test','POST',{});
            $('directCalendarStatus').textContent=source.name+': forbindelsen virker ('+v.count+' aftaler fundet).';
          }catch(e){$('directCalendarStatus').textContent=source.name+': '+e.message}
          test.disabled=false;
        });
        buttons.appendChild(test);buttons.appendChild(del);row.appendChild(buttons);root.appendChild(row);
      });
    }catch(e){$('directCalendarStatus').textContent='Kunne ikke hente kalenderforbindelser: '+e.message}
  }
  function openDirectCalendar(){
    if(!accountIsAdmin())return;
    var html='<form id="entryForm" class="form-grid">'+
      field('Udbyder','<select name="provider" id="dcProvider"><option value="google">Google Kalender</option><option value="microsoft">Microsoft 365 / Outlook</option><option value="icloud">iCloud CalDAV</option><option value="ics">ICS (skrivebeskyttet)</option></select>')+
      field('Visningsnavn','<input name="name" maxlength="80" required placeholder="Fx Antons kalender">')+
      field('Standardperson / farve','<select name="person_id">'+personOptions('','Fælles / neutral')+'</select>')+
      '<div id="dcURLField" class="field field-wide hidden"><label>Kalenderadresse (HTTPS)</label><input name="url" type="url" placeholder="https://.../calendar.ics eller /caldav/"></div>'+
      '<div id="dcUsernameField" class="field hidden"><label>Apple ID / brugernavn</label><input name="username" autocomplete="off"></div>'+
      '<div id="dcClientField" class="field hidden"><label>OAuth Client ID</label><input name="client_id" autocomplete="off" maxlength="300"></div>'+
      '<div class="field" id="dcSecretField"><label id="dcSecretLabel">OAuth Client Secret</label><input name="secret" type="password" autocomplete="new-password" maxlength="4096"></div>'+
      '<p id="dcHelp" class="muted field-wide"></p>'+
      '<div class="form-actions"><button type="submit" class="primary">Opret forbindelse</button></div></form>';
    openModal('Forbind kalender',html);
    var f=$('entryForm').elements;
    function update(){
      var p=f.provider.value,oauth=p==='google'||p==='microsoft';
      $('dcURLField').classList.toggle('hidden',oauth);
      $('dcUsernameField').classList.toggle('hidden',p!=='icloud');
      $('dcClientField').classList.toggle('hidden',!oauth);
      $('dcSecretField').classList.toggle('hidden',p==='ics');
      $('dcSecretLabel').textContent=p==='icloud'?'App-specifik adgangskode':'OAuth Client Secret';
      $('dcHelp').textContent=oauth?'Opret en webapp i udbyderens udviklerportal. Registrér redirect URL: '+window.location.origin+'/api/direct-calendars/oauth/callback. Klik derefter Forbind konto på den oprettede forbindelse.':p==='icloud'?'Indtast den præcise CalDAV-kalenders HTTPS-adresse og en app-specifik adgangskode fra Apple. Ingen Apple ID-adgangskode her.':'Indsæt en privat eller offentlig HTTPS .ics-adresse. Dette er skrivebeskyttet.';
      f.url.required=!oauth;f.client_id.required=oauth;f.secret.required=p!=='ics';f.username.required=p==='icloud';
    }
    f.provider.addEventListener('change',update);update();
    $('entryForm').addEventListener('submit',async function(e){
      e.preventDefault();
      try{
        var d={provider:f.provider.value,name:f.name.value,person_id:f.person_id.value,url:f.url.value,username:f.username.value,client_id:f.client_id.value,secret:f.secret.value};
        await api('/api/direct-calendars','POST',d);
        closeModal();await loadDirectCalendars();await load();
      }catch(error){$('formError').textContent=error.message}
    });
  }
  $('directCalendarAddBtn').addEventListener('click',openDirectCalendar);

  async function loadEmailSettings(){
    if(!accountIsAdmin()){$('emailSettingsPanel').classList.add('hidden');return}
    $('emailSettingsPanel').classList.remove('hidden');
    try{
      var cfg=await api('/api/email/config');
      $('smtpHost').value=cfg.host||'';
      $('smtpPort').value=cfg.port||587;
      $('smtpUsername').value=cfg.username||'';
      $('smtpFrom').value=cfg.from||'';
      $('smtpPassword').value='';$('smtpClearPassword').checked=false;
      $('smtpStatus').textContent=cfg.secret_set?'SMTP-adgangskode er gemt krypteret.':'Ingen SMTP-adgangskode gemt.';
      var root=$('smtpRecipients');root.replaceChildren();
      S.people.forEach(function(p){
        var row=el('div',{'class':'settings-item'});
        var title=el('strong',null,p.name);row.appendChild(title);
        var field=el('input',{'type':'email','placeholder':'Modtageradresse','aria-label':'E-mail til '+p.name});
        var saved=(cfg.recipients||[]).find(function(x){return x.person_id===p.id});
        field.value=saved?saved.email:'';
        row.appendChild(field);
        var button=el('button',{'type':'button','class':'minor'},'Gem adresse');
        button.addEventListener('click',async function(){
          button.disabled=true;
          try{
            await api('/api/email/recipient','PUT',{person_id:p.id,email:field.value.trim()});
            $('smtpStatus').textContent='Modtager for '+p.name+' er gemt.';
          }catch(e){$('smtpStatus').textContent=e.message}
          button.disabled=false;
        });row.appendChild(button);
        var check=el('button',{'type':'button','class':'minor'},'Send testmail');
        check.addEventListener('click',async function(){
          check.disabled=true;$('smtpStatus').textContent='Sender testmail til '+p.name+'…';
          try{await api('/api/email/test','POST',{person_id:p.id});$('smtpStatus').textContent='Testmail sendt til '+p.name+'.';}
          catch(e){$('smtpStatus').textContent='Testmail fejlede: '+e.message}
          check.disabled=false;
        });row.appendChild(check);root.appendChild(row);
      });
    }catch(e){$('smtpStatus').textContent='Kunne ikke hente SMTP: '+e.message}
  }
  $('smtpSaveBtn').addEventListener('click',async function(){
    var button=$('smtpSaveBtn');button.disabled=true;
    try{
      var cfg=await api('/api/email/config','PUT',{
        host:$('smtpHost').value.trim(),port:Number($('smtpPort').value),username:$('smtpUsername').value.trim(),
        from:$('smtpFrom').value.trim(),password:$('smtpPassword').value,
        clear_password:$('smtpClearPassword').checked
      });
      $('smtpPassword').value='';$('smtpClearPassword').checked=false;
      $('smtpStatus').textContent='SMTP-konfigurationen er gemt.'+(cfg.secret_set?' Adgangskoden er beskyttet.':'');
    }catch(e){$('smtpStatus').textContent='Kunne ikke gemme SMTP: '+e.message}
    button.disabled=false;
  });

  function canPush(){
    return ('serviceWorker' in navigator)&&('PushManager' in window)&&('Notification' in window)&&window.isSecureContext;
  }
  function loadPushSettings(){
    var select=$('pushPerson');
    select.replaceChildren();
    var account=S.account||{};
    var choices=account.role==='admin'?S.people:S.people.filter(function(p){return p.id===account.person_id});
    choices.forEach(function(p){
      var opt=document.createElement('option');opt.value=p.id;opt.textContent=p.name;select.appendChild(opt);
    });
    if(account.person_id)select.value=account.person_id;
    if(!canPush()){
      $('pushStatus').textContent='Web Push understøttes ikke af denne browser eller dette iPadOS. Brug e-mailnotifikationer i stedet.';
      $('pushEnableBtn').disabled=true;$('pushDisableBtn').disabled=true;return;
    }
    if(!choices.length){
      $('pushStatus').textContent='En administrator skal knytte din login-konto til et familiemedlem, før du kan aktivere push.';
      $('pushEnableBtn').disabled=true;return;
    }
    $('pushEnableBtn').disabled=false;
    var installed=window.navigator.standalone||(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches);
    $('pushStatus').textContent=installed?'Du kan aktivere pushnotifikationer på denne enhed.':'På iPhone/iPad skal du først vælge Del → Føj til hjemmeskærm og åbne FamilieHub derfra.';
  }
  function decodeVAPID(key){
    var base64=key.replace(/-/g,'+').replace(/_/g,'/');
    var padding='='.repeat((4-base64.length%4)%4);
    var raw=atob(base64+padding);
    return Uint8Array.from(raw,function(c){return c.charCodeAt(0)});
  }
  $('pushEnableBtn').addEventListener('click',async function(){
    if(!canPush())return;
    // Browser permission must be requested immediately in response to this click.
    var permission=await Notification.requestPermission();
    if(permission!=='granted'){$('pushStatus').textContent='Notifikationstilladelse blev ikke givet.';return}
    var button=$('pushEnableBtn');button.disabled=true;
    try{
      var config=await api('/api/push/key');
      var registration=await navigator.serviceWorker.register('/sw.js',{scope:'/'});
      var ready=await navigator.serviceWorker.ready;
      var old=await ready.pushManager.getSubscription();
      var subscription=old||await ready.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeVAPID(config.public_key)});
      var info=subscription.toJSON();
      await api('/api/push/subscribe','POST',{endpoint:info.endpoint,keys:info.keys,person_id:$('pushPerson').value});
      $('pushStatus').textContent='Pushnotifikationer er aktive på denne enhed.';
    }catch(e){$('pushStatus').textContent='Push kunne ikke aktiveres: '+e.message}
    button.disabled=false;
  });
  $('pushDisableBtn').addEventListener('click',async function(){
    if(!canPush())return;
    try{
      var ready=await navigator.serviceWorker.ready;
      var subscription=await ready.pushManager.getSubscription();
      if(subscription){
        await api('/api/push/unsubscribe','POST',{endpoint:subscription.endpoint});
        await subscription.unsubscribe();
      }
      $('pushStatus').textContent='Pushnotifikationer er slået fra på denne enhed.';
    }catch(e){$('pushStatus').textContent='Push kunne ikke fjernes: '+e.message}
  });
  function loadBuild(){fetch('/api/version',{cache:'no-store',credentials:'same-origin'}).then(function(r){return r.json()}).then(function(v){var commit=(v.commit||'dev').substring(0,8);$('buildVersion').textContent=' · Build '+commit}).catch(function(){})}
  planningTools=window.FamilyHubPlanningTools.setup({S:S,$:$,el:el,esc:esc,api:api,nameOf:nameOf,repeatLabel:repeatLabel,isAdmin:accountIsAdmin,openModal:openModal,closeModal:closeModal,receipt:showSavedPlannerPlan,load:load});
  tabletTools=window.FamilyHubTablets.setup({S:S,$:$,el:el,esc:esc,api:api,isAdmin:accountIsAdmin,openModal:openModal,closeModal:closeModal});
  needsAdmin=window.FamilyHubNeedsAdmin.setup({S:S,esc:esc,api:api,nameOf:nameOf,isAdmin:accountIsAdmin,openModal:openModal,closeModal:closeModal,refresh:function(){return followupTools.refresh()}});
  statusTools=window.FamilyHubStatusBoard.setup({hosts:['statisticsStatus'],filterHosts:['peopleFilters','taskPeopleFilters','statisticsPeopleFilters'],api:api,nameOf:nameOf,colorOf:colorOf,isAdmin:accountIsAdmin,
    isVisible:function(){return S.page==='statistik'},filter:function(){return S.statsFilter},
    canAct:function(item){return item.kind==='task'||item.kind==='idle'||accountIsAdmin()||!!(S.account&&S.account.person_id&&S.account.person_id===item.assigned_to)},
    reviewNeed:function(item){needsAdmin.review(item)},refresh:function(){return followupTools.refresh()}});
  followupTools=window.FamilyHubFollowup.setup({onBoard:function(b){statusTools.setBoard(b.status_board);needsAdmin.setBoard(b.status_board);renderTasks();if(S.page==='opgaver')renderTasksPage()},onBoardError:function(e){statusTools.stale('Status kunne ikke opdateres: '+e.message)},onClear:function(){statusTools.clear();needsAdmin.clear()},S:S,esc:esc,api:api,nameOf:nameOf,isAdmin:accountIsAdmin,openModal:openModal,closeModal:closeModal,afterChange:async function(){await load();if(S.page==='opgaver')await loadTasksPage()}});
  dayRollover=window.FamilyHubDayRollover.watch({onChange:rolloverDay});
  restoreDisplaySettings();
  loadBuild();
  init();
})();
