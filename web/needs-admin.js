/* Explicit adult setup, preview and retirement of selected scheduled series. */
(function(root){
 'use strict';
 function setup(c){
  var board=null;
  function $(id){return document.getElementById(id)}
  function esc(v){return c.esc(v)}
  function n(tag,text,cls){var e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e}
  function button(text,fn){var b=n('button',text,'minor');b.type='button';b.addEventListener('click',fn);return b}
  function rid(){var a=new Uint32Array(4);root.crypto.getRandomValues(a);return Array.from(a).map(function(x){return x.toString(16).padStart(8,'0')}).join('')}
  function field(text,html,wide){return '<label class="field'+(wide?' field-wide':'')+'">'+text+html+'</label>'}
  function personOptions(selected){return c.S.people.map(function(p){return '<option value="'+esc(p.id)+'" '+(p.id===selected?'selected':'')+'>'+esc(p.name)+'</option>'}).join('')}
  function render(){
   var panel=$('needsPanel');if(!panel)return;panel.classList.toggle('hidden',!c.isAdmin());if(!c.isAdmin()||!board)return;
   var list=$('needsAdminList');list.replaceChildren();if(!board.needs.series.length)list.appendChild(n('p','Ingen behovsopgaver endnu. Opret fx opvaskemaskinen, og v\u00e6lg hvem der har ansvaret.','muted'));
   board.needs.series.forEach(function(s){var row=n('article',undefined,'need-admin-row');row.appendChild(n('strong',s.title));row.appendChild(n('p',(s.active?'Aktiv':'P\u00e5 pause')+' \u00b7 Ansvar nu: '+c.nameOf(s.owner)+' \u00b7 Frist efter aktivering: '+s.deadline_hours+' timer','muted'));row.appendChild(button('Redig\u00e9r',function(){edit(s)}));row.appendChild(button('Historik',function(){history(s)}));list.appendChild(row)})
  }
  async function edit(existing){
   var d=existing||{title:'',members:[],starter:'',start_date:root.FamilyHubPlannerDates.today(),week_start:c.S.weekStart,rotate_weeks:1,deadline_hours:12,points:3,minutes:15,active:true};
   var templates=c.S.templates||[],options='<option value="">Eget navn</option>'+templates.map(function(t){return '<option value="'+esc(t.id)+'">'+esc(t.title)+'</option>'}).join('');
   c.openModal(existing?'Redig\u00e9r behovsopgave':'Ny behovsopgave',
    '<form id="needEditor" class="form-grid">'+field('Opgave fra arkivet (valgfri)','<select name="template_id">'+options+'</select>',true)+
    field('Navn','<input name="title" required maxlength="150" value="'+esc(d.title)+'" placeholder="Fx t\u00f8mme opvaskemaskinen">',true)+
    '<fieldset class="field-wide need-members"><legend>Hvem deler ansvaret?</legend>'+c.S.people.map(function(p){return '<label><input type="checkbox" name="members" value="'+esc(p.id)+'" '+(d.members.indexOf(p.id)!==-1?'checked':'')+'> '+esc(p.name)+'</label>'}).join('')+'</fieldset>'+
    field('Hvem starter?','<select name="starter" required>'+personOptions(d.starter)+'</select>')+
    field('Byt ansvar','<select name="rotate_weeks"><option value="0">Fast ansvarlig</option><option value="1">Hver uge</option><option value="2">Hver anden uge</option><option value="4">Hver fjerde uge</option></select>')+
    field('Fra dato','<input type="date" name="start_date" required value="'+esc(d.start_date)+'">')+
    field('Ugen starter','<select name="week_start">'+['S\u00f8ndag','Mandag','Tirsdag','Onsdag','Torsdag','Fredag','L\u00f8rdag'].map(function(day,i){return '<option value="'+i+'">'+day+'</option>'}).join('')+'</select>')+
    field('Frist efter aktivering (timer)','<input name="deadline_hours" type="number" min="1" max="168" required value="'+d.deadline_hours+'">')+
    field('Belastningspoint pr. udf\u00f8relse','<input name="points" type="number" min="1" max="20" required value="'+d.points+'">')+
    field('Minutter pr. udf\u00f8relse','<input name="minutes" type="number" min="1" max="240" required value="'+d.minutes+'">')+
    '<label class="field ai-check"><input name="active" type="checkbox" '+(d.active?'checked':'')+'> Aktiv (ellers pause)</label>'+
    '<p class="muted field-wide">Der oprettes ingen daglige pligter. \u00c9n person har ansvaret ad gangen, men opgaven t\u00e6ller f\u00f8rst, n\u00e5r nogen trykker Der er behov. \u00c5bne forekomster beholder deres ansvar og oprindelige frist ved \u00e6ndringer og pause.</p>'+
    (!existing?'<details class="field-wide"><summary>Erstat gamle planlagte opgaver (valgfrit)</summary><p class="muted">V\u00e6lg selv de pr\u00e6cise serier, der skal stoppe fra startdatoen. Intet v\u00e6lges automatisk. Afkrydsninger og restopgaver bevares.</p><div id="needReplacements">Henter serier...</div></details>':'')+
    '<p id="needEditorStatus" class="error field-wide" role="status"></p><div class="form-actions"><button class="primary" type="submit">Vis forslag</button></div></form>');
   var form=$('needEditor'),f=form.elements,replacements=[];
   f.template_id.value=d.template_id||'';f.week_start.value=String(d.week_start);f.rotate_weeks.value=String(d.rotate_weeks);
   f.template_id.addEventListener('change',function(){var t=templates.find(function(x){return x.id===f.template_id.value});if(t){f.title.value=t.title;f.points.value=t.points;f.minutes.value=t.minutes}});
   if(!existing){try{var data=await c.api('/api/planner/diagnostics');if(!$('needReplacements'))return;replacements=(data.tasks||[]).filter(function(x){return !x.inactive_from||x.inactive_from>root.FamilyHubPlannerDates.today()});var box=$('needReplacements');box.replaceChildren();replacements.forEach(function(x){var label=n('label',undefined,'need-replacement'),input=n('input');input.type='checkbox';input.name='replacement';input.value=x.id;label.appendChild(input);label.appendChild(document.createTextNode(x.title+' \u00b7 '+c.nameOf(x.owner_today)+' \u00b7 '+x.id.slice(0,8)+' \u00b7 '+x.completed+' afkrydsninger'));box.appendChild(label)});if(!replacements.length)box.appendChild(n('p','Ingen aktive planlagte serier.','muted'))}catch(e){if($('needReplacements'))$('needReplacements').textContent='Kunne ikke hente gamle serier: '+e.message}}
   form.addEventListener('submit',async function(e){e.preventDefault();var b=form.querySelector('button[type="submit"]');if(b.disabled)return;b.disabled=true;
    var v={title:f.title.value,template_id:f.template_id.value,members:Array.from(form.querySelectorAll('[name="members"]:checked')).map(function(x){return x.value}),starter:f.starter.value,start_date:f.start_date.value,week_start:Number(f.week_start.value),rotate_weeks:Number(f.rotate_weeks.value),deadline_hours:Number(f.deadline_hours.value),points:Number(f.points.value),minutes:Number(f.minutes.value),active:f.active.checked,replace:[]};
    if(v.members.length===1){v.starter=v.members[0];v.rotate_weeks=0}if(existing){v.id=existing.id;v.version=existing.version}
    Array.from(form.querySelectorAll('[name="replacement"]:checked')).forEach(function(input){var x=replacements.find(function(x){return x.id===input.value});v.replace.push({id:x.id,snapshot:x.snapshot})});
    try{var p=await c.api('/api/needs/preview','POST',v);preview(v,p)}catch(err){if($('needEditorStatus'))$('needEditorStatus').textContent=err.message;b.disabled=false}
   });
  }
  function preview(v,p){
   var html='<p><strong>'+esc(p.config.title)+'</strong> \u00b7 '+p.config.points+' point / '+p.config.minutes+' minutter pr. faktisk udf\u00f8relse.</p><p>Frist: '+p.config.deadline_hours+' timer efter aktivering. Ingen pligt, mens der ikke er behov.</p><table class="need-preview"><thead><tr><th>Fra</th><th>Til</th><th>Ansvarlig for nye behov</th></tr></thead><tbody>'+p.rotation.map(function(w){return '<tr><td>'+esc(w.from)+'</td><td>'+esc(w.until)+'</td><td>'+esc(c.nameOf(w.owner))+'</td></tr>'}).join('')+'</tbody></table>';
   if(!p.config.active)html+='<p class="warning">Behovsopgaven s\u00e6ttes p\u00e5 pause. Eksisterende \u00e5bne forekomster bevares.</p>';
   if(p.replaced.length)html+='<p class="warning">Disse '+p.replaced.length+' planlagte serier stopper fra '+esc(v.start_date)+': '+p.replaced.map(esc).join(', ')+'. Historik og allerede registrerede restopgaver slettes ikke.</p>';
   html+='<p class="muted">Gamle \u00e5bne behov beholder deres oprindelige ansvar, frist og belastning. Tjek uden behov t\u00e6ller ikke som udf\u00f8rt arbejde.</p><p id="needSaveStatus" role="status" class="error"></p><div class="form-actions"><button id="needApprove" type="button" class="primary">Godkend og gem behovsopgave</button><button id="needCancel" type="button" class="minor">Annuller</button></div>';
   c.openModal('Godkend behovsopgave',html);var request=Object.assign({},v,{preview_hash:p.hash,request_id:rid(),confirm:true});
   $('needCancel').addEventListener('click',c.closeModal);
   $('needApprove').addEventListener('click',async function(){var b=$('needApprove');if(b.disabled)return;b.disabled=true;try{await c.api('/api/needs/save','POST',request);c.closeModal();$('needsAdminStatus').textContent='Behovsopgaven er gemt. Den vises under Ved behov p\u00e5 statusboardet.';await c.refresh()}catch(e){if($('needSaveStatus'))$('needSaveStatus').textContent=e.message;b.disabled=false}})
  }
  async function history(series){
   c.openModal('Historik \u00b7 '+series.title,'<p class="muted">Tjek uden behov og aflysninger er ikke udf\u00f8rt arbejde. Historikken indeholder de faktiske handlinger.</p><div id="needHistory"></div><button id="needHistoryMore" class="minor" type="button">Vis flere</button><p id="needHistoryStatus" role="status" class="error"></p>');var before='';
   async function load(){var b=$('needHistoryMore');if(!b)return;b.disabled=true;try{var data=await c.api('/api/needs/history?id='+encodeURIComponent(series.id)+(before?'&before='+encodeURIComponent(before):''));var box=$('needHistory');if(!box)return;data.entries.forEach(function(r){var d;try{d=JSON.parse(r.detail)}catch(e){d={}}var text=r.recorded_at+' \u00b7 '+({configure:'Ops\u00e6tning',activate:'Behov aktiveret',check:'Tjekket uden behov',complete:'Udf\u00f8rt',cancel:'Afmeldt',help:'Hj\u00e6lp \u00f8nsket',reassign:'Overdraget',defer:'Ny frist'})[r.action]+' \u00b7 '+r.actor;if(d.Request&&d.Request.note)text+=' \u00b7 '+d.Request.note;box.appendChild(n('p',text))});before=data.next_before;b.disabled=!before;b.classList.toggle('hidden',!before)}catch(e){if($('needHistoryStatus'))$('needHistoryStatus').textContent=e.message;b.disabled=false}}
   $('needHistoryMore').addEventListener('click',load);await load()
  }
  function review(item){
   c.openModal('Vurder behovsopgave','<p><strong>'+esc(item.title)+'</strong></p><p>Oprindelig frist: '+esc(item.due_at)+' \u00b7 Oprindeligt ansvar: '+esc(c.nameOf(item.original_owner))+'</p><form id="needReview" class="form-grid">'+field('Handling','<select name="action"><option value="cancel">Ikke l\u00e6ngere n\u00f8dvendig</option><option value="reassign">Overdrag denne forekomst</option><option value="defer">Aftal ny frist</option></select>',true)+field('Ny ansvarlig','<select name="person_id">'+personOptions(item.assigned_to)+'</select>')+field('Ny frist (tid p\u00e5 denne enhed)','<input name="due_at" type="datetime-local">')+field('Begrundelse (kr\u00e6ves ved afmelding)','<input name="note" maxlength="300">',true)+'<p id="needReviewStatus" role="status" class="error field-wide"></p><div class="form-actions"><button class="primary" type="submit">Godkend og gem</button></div></form>');
   var form=$('needReview'),request=rid();form.addEventListener('submit',async function(e){e.preventDefault();var f=form.elements,b=form.querySelector('button');if(b.disabled)return;var action=f.action.value,v={series_id:item.series_id,occurrence_id:item.id,version:item.version,action:action,request_id:request,note:f.note.value};if(action==='reassign')v.person_id=f.person_id.value;if(action==='defer'){var d=new Date(f.due_at.value);if(!Number.isFinite(d.getTime())){$('needReviewStatus').textContent='V\u00e6lg en gyldig frist';return}v.due_at=d.toISOString()}
    b.disabled=true;try{await c.api('/api/needs/action','POST',v);c.closeModal();await c.refresh()}catch(err){if($('needReviewStatus'))$('needReviewStatus').textContent=err.message;b.disabled=false}
   })
  }
  $('needAddBtn').addEventListener('click',function(){edit(null)});
  return {setBoard:function(b){board=b;render()},render:render,review:review,clear:function(){board=null;$('needsAdminList').replaceChildren();$('needsPanel').classList.add('hidden')}};
 }
 root.FamilyHubNeedsAdmin={setup:setup};
})(window);
