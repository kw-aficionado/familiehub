/* Current work, not a second task store. Shared by app and paired tablet. */
(function(root){
 'use strict';
 function countFor(board,id){if(!board)return null;if(!id)return board.totals;return (board.people||[]).find(function(p){return p.person_id===id})||{open:0,overdue:0,done:0,later:0,points:0}}
 function selectItems(board,id,mode){return (board&&board.items||[]).filter(function(i){return (!id||i.assigned_to===id)&&(mode==='done'?i.done:mode==='later'?i.later:mode==='overdue'?!i.done&&!i.later&&i.overdue:!i.done&&!i.later)})}
 function requestID(){var a=new Uint32Array(4);root.crypto.getRandomValues(a);return Array.from(a).map(function(x){return x.toString(16).padStart(8,'0')}).join('')}
 function setup(c){
  var board=null,fresh=false,staleText='',states={},notice='';
  function $(id){return document.getElementById(id)}
  function n(tag,text,cls){var el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el}
  function name(id){return id?(c.nameOf(id)||'Tidligere person'):'F\u00e6lles'}
  function button(text,fn,cls){var b=n('button',text,cls||'minor');b.type='button';b.addEventListener('click',fn);return b}
  function date(value){if(!value)return '';var d=new Date(value.length===10?value+'T12:00:00Z':value);if(!Number.isFinite(d.getTime()))return value;return new Intl.DateTimeFormat('da-DK',{timeZone:'Europe/Copenhagen',day:'numeric',month:'short',hour:value.length===10?undefined:'2-digit',minute:value.length===10?undefined:'2-digit'}).format(d)}
  function current(){return fresh&&board&&board.today===root.FamilyHubPlannerDates.today()&&(!c.isOnline||c.isOnline())}
  function permitted(item){if(!current())return false;return c.canAct?c.canAct(item):false}
  async function send(item,action,b,extra){
   if(!current()){staleText='Datoen er skiftet eller forbindelsen er usikker. Opdaterer...';fresh=false;render();await c.refresh();return}
   if(!b._requestID)b._requestID=requestID();b.disabled=true;notice='Gemmer...';
   var path,body;
   if(item.kind==='task'){path=c.tablet?'tasks/'+item.id+'/toggle':'/api/tasks/'+item.id+'/toggle';body={day:item.day,done:true}}
   else if(item.kind==='followup'){path=c.tablet?'followup/action':'/api/followup/action';body={task_id:item.id,key:item.key,version:item.version,action:action,request_id:b._requestID}}
   else{path=c.tablet?'needs/action':'/api/needs/action';body={series_id:item.series_id||item.id,occurrence_id:item.kind==='need'?item.id:undefined,version:item.version,action:action,request_id:b._requestID};if(extra)Object.keys(extra).forEach(function(k){body[k]=extra[k]})}
   try{var result=await c.api(path,'POST',body);notice=result&&result.already_open?'Opgaven var allerede aktiv; der er ikke oprettet en kopi.':'Gemt';await c.refresh()}
   catch(e){notice=e.message;fresh=false;staleText='Handlingen kunne ikke bekr\u00e6ftes. Opdat\u00e9r f\u00f8r n\u00e6ste fors\u00f8g.';render()}
  }
  function card(item){
   var row=n('article',undefined,'status-work-item');row.setAttribute('data-status-id',item.id);row.setAttribute('data-kind',item.kind);
   row.appendChild(n('strong',item.title));row.appendChild(n('small',name(item.assigned_to),'muted'));
   if(item.original_owner&&item.original_owner!==item.assigned_to)row.appendChild(n('small','Oprindeligt ansvar: '+name(item.original_owner),'muted'));
   var text=item.done?'Afsluttet':item.overdue?'Forsinket':item.later?'Udskudt':'\u00c5ben';if(item.help_requested)text+=' \u00b7 Hj\u00e6lp \u00f8nskes';
   row.appendChild(n('span',text,'followup-badge '+(item.overdue||item.help_requested?'red':item.later?'deferred':'neutral')));
   row.appendChild(n('small','Frist: '+date(item.due_at||item.due_on)+(item.deferred_until?' \u00b7 Aftalt ny frist: '+date(item.deferred_until):''),'muted'));
   row.appendChild(n('small',item.points+' point \u00b7 '+item.minutes+' min.','muted'));
   if(!item.done&&!item.later){var actions=n('div',undefined,'ai-actions'),b=button('Udf\u00f8rt',function(){send(item,'complete',b)},'primary');b.disabled=!permitted(item);actions.appendChild(b);
    if(item.kind!=='task'){var h=button('Bed om hj\u00e6lp',function(){send(item,'help',h)});h.disabled=!permitted(item)||item.help_requested;actions.appendChild(h)}
    if(item.kind==='need'&&c.reviewNeed&&c.isAdmin&&c.isAdmin())actions.appendChild(button('Vurder',function(){c.reviewNeed(item)}));row.appendChild(actions);
   }
   if(item.later&&item.kind==='followup'&&!c.tablet)row.appendChild(n('small','Vurderes under Restopgaver.','muted'));
   return row;
  }
  function renderHost(hostID){
   var host=$(hostID);if(!host)return;
   if(!board){host._statusSignature=null;host.classList.add('hidden');host.replaceChildren();return}
   host.classList.remove('hidden');var filter=c.filter(hostID)||'',st=states[hostID]||(states[hostID]={mode:'open',expanded:false,limit:30,waiting:true});
   var count=countFor(board,filter),list=selectItems(board,filter,st.mode);
   // Do not replace identical DOM every tablet poll. This preserves focus and
   // scroll position and avoids repeated layout work while nothing has changed.
   var signature=JSON.stringify([board.today,board.items,board.needs,filter,count,st,current(),staleText,notice,c.permissions?c.permissions():null]);
   if(host._statusSignature===signature)return;host._statusSignature=signature;
   var focus=document.activeElement,focusKey=focus&&host.contains(focus)?focus.getAttribute('data-status-focus'):null;
   host.replaceChildren();
   var head=n('div',undefined,'status-head');head.appendChild(n('h2','Status i dag \u00b7 '+date(board.today)));head.appendChild(button('Opdat\u00e9r',function(){c.refresh()}));host.appendChild(head);
   host.appendChild(n('p',(filter?name(filter)+' \u00b7 ':'Hele familien \u00b7 ')+'Aktuelt arbejde, uanset hvilken kalenderdato der vises.','muted status-note'));
   var totals=n('div',undefined,'status-totals');
   [['open','\u00c5bne nu'],['overdue','Heraf forsinkede'],['done','Afsluttet p\u00e5 listen'],['later','Udskudt']].forEach(function(pair){var mode=pair[0];if(mode==='later'&&!count.later)return;var b=button('',function(){st.mode=mode;st.expanded=true;st.limit=30;renderHost(hostID)},'status-total'+(st.mode===mode?' selected':''));b.setAttribute('data-status-focus',mode);b.setAttribute('data-status-bucket',mode);b.appendChild(n('strong',String(count[mode]||0)));b.appendChild(n('span',pair[1]));b.setAttribute('aria-pressed',String(st.mode===mode));totals.appendChild(b)});host.appendChild(totals);
   if(!filter){var people=n('div',undefined,'status-person-summary');(board.people||[]).forEach(function(p){if(!p.person_id&&!p.open&&!p.done)return;var b=button(name(p.person_id)+' \u00b7 '+p.open+' \u00e5bne'+(p.overdue?' \u00b7 '+p.overdue+' forsinkede':''),function(){c.setFilter(p.person_id,hostID)},'status-person');b.setAttribute('data-status-focus','person-'+p.person_id);people.appendChild(b)});host.appendChild(people)}
   if(!current())host.appendChild(n('p',staleText||'Viser senest hentede tal. Afkrydsning er midlertidigt sl\u00e5et fra.','warning'));
   if(board.warning)host.appendChild(n('p',board.warning,'warning'));
   if(!board.followup_enabled)host.appendChild(n('p','Tidligere restopgaver kr\u00e6ver aktivering under Indstillinger \u2192 Restopgaver og opf\u00f8lgning.','muted status-note'));
   var message=n('p',notice,'status-action-message');message.setAttribute('role','status');host.appendChild(message);
   var details=n('details',undefined,'status-item-details');details.open=st.expanded;details.appendChild(n('summary','Se opgaverne \u00b7 '+list.length));details.addEventListener('toggle',function(){st.expanded=details.open});
   var grid=n('div',undefined,'followup-grid');list.slice(0,st.limit).forEach(function(i){grid.appendChild(card(i))});if(!list.length)grid.appendChild(n('p','Ingen opgaver i denne kategori.','muted'));details.appendChild(grid);
   if(list.length>st.limit)details.appendChild(button('Vis flere',function(){st.limit+=30;renderHost(hostID)}));
   details.appendChild(n('p','Forsinkede er en del af \u00e5bne nu. En ugeopgave t\u00e6lles kun \u00e9n gang. Afsluttede omfatter dagens afkrydsninger (ogs\u00e5 ugeopgaver) og behovsopgaver udf\u00f8rt i dag. Gamle rutineafkrydsninger st\u00e5r i historikken.','muted status-note'));host.appendChild(details);
   var openIDs={};(board.needs.occurrences||[]).forEach(function(o){if(o.status==='open')openIDs[o.series_id]=true});
   var waiting=(board.needs.series||[]).filter(function(s){return s.active&&!openIDs[s.id]&&(!filter||s.owner===filter)});
   if(waiting.length){var w=n('details',undefined,'status-needs');w.open=st.waiting;w.appendChild(n('summary','Ved behov \u00b7 '+waiting.length));w.appendChild(n('p','Ansvar er ikke en daglig pligt. Aktiv\u00e9r kun, n\u00e5r der faktisk er noget at g\u00f8re.','muted'));w.addEventListener('toggle',function(){st.waiting=w.open});
    waiting.forEach(function(s){var row=n('article',undefined,'need-idle');row.setAttribute('data-need-id',s.id);row.appendChild(n('strong',s.title));row.appendChild(n('p',name(s.owner)+' \u00b7 '+(s.available?'Afventer behov \u00b7 Frist '+s.deadline_hours+' timer efter aktivering':'Starter '+date(s.start_date)),'muted'));if(s.last_checked_on===board.today)row.appendChild(n('small','Tjekket i dag. Det t\u00e6ller ikke som udf\u00f8rt arbejde.','muted'));
     var item={kind:'idle',id:s.id,version:s.version,assigned_to:s.owner},actions=n('div',undefined,'ai-actions'),activate=button('Der er behov',function(){send(item,'activate',activate)},'primary'),check=button('Tjekket \u2013 intet behov',function(){send(item,'check',check)});
     activate.disabled=!s.available||!permitted(item);check.disabled=!s.available||!permitted(item)||s.last_checked_on===board.today;actions.appendChild(activate);actions.appendChild(check);row.appendChild(actions);w.appendChild(row)});host.appendChild(w)
   }
   if(focusKey){Array.from(host.querySelectorAll('[data-status-focus]')).some(function(el){if(el.getAttribute('data-status-focus')===focusKey){el.focus({preventScroll:true});return true}return false})}
  }
  function decorate(hostID){
   var host=$(hostID);if(!host)return;
   var live=current();
   Array.from(host.querySelectorAll('[data-person-id]')).forEach(function(b){
    var old=b.querySelector('.status-filter-count');if(old)old.remove();
    if(!board){b.removeAttribute('title');return}
    var ct=countFor(board,b.getAttribute('data-person-id'));
    var text=live?(ct.open?String(ct.open):'\u2713'):'?';
    // Unknown status applies to every counter, including the overdue subset.
    // Never leave yesterday's overdue number attached to an offline badge.
    var badge=n('span',text,'status-filter-count'+(live&&ct.overdue?' overdue':''));
    badge.setAttribute('aria-hidden','true');
    if(live&&ct.overdue)badge.appendChild(n('small','!'+ct.overdue));
    b.appendChild(badge);
    b.title=(b.getAttribute('aria-label')||'')+' \u00b7 '+(live?
     ct.open+' \u00e5bne i dag, heraf '+ct.overdue+' forsinkede':
     'Status ukendt \u2013 visningen skal opdateres');
   });
  }
  function render(){(c.hosts||[]).forEach(renderHost);(c.filterHosts||[]).forEach(decorate)}
  return {setBoard:function(b){board=b||null;fresh=!!b;staleText='';render()},render:render,decorate:decorate,stale:function(text){fresh=false;staleText=text||'';render()},clear:function(){board=null;fresh=false;notice='';states={};render()},getBoard:function(){return board}};
 }
 var api={setup:setup,countFor:countFor,selectItems:selectItems};root.FamilyHubStatusBoard=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
