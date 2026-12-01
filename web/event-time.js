/* Read-only appointment times. No requests and no writes. */
(function(root,factory){
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.FamilyHubEventTime=api;
})(typeof window!=='undefined'?window:this,function(){
  'use strict';
  var zone='Europe/Copenhagen';
  var detailed=new Intl.DateTimeFormat('da-DK',{timeZone:zone,weekday:'long',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZoneName:'short'});
  var timeOnly=new Intl.DateTimeFormat('da-DK',{timeZone:zone,hour:'2-digit',minute:'2-digit',hour12:false});
  var dateOnly=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
  function parse(value){
    if(typeof value!=='string'||!/(?:Z|[+-]\d{2}:\d{2})$/i.test(value))return null;
    var date=new Date(value);return Number.isFinite(date.getTime())?date:null;
  }
  function details(event){
    event=event||{};var start=parse(event.start_at),end=parse(event.end_at);
    if(start&&end&&end<=start)end=null;
    return {start:start?detailed.format(start):'Ikke oplyst',end:end?detailed.format(end):'Ikke oplyst',zone:zone};
  }
  function range(event){
    event=event||{};var start=parse(event.start_at),end=parse(event.end_at);
    if(!start)return 'Tid ikke oplyst';
    if(!end||end<=start)return timeOnly.format(start)+' \u00b7 Slut ikke oplyst';
    return timeOnly.format(start)+'\u2013'+timeOnly.format(end)+(dateOnly.format(start)!==dateOnly.format(end)?' ('+new Intl.DateTimeFormat('da-DK',{timeZone:zone,day:'numeric',month:'short'}).format(end)+')':'');
  }
  return {details:details,range:range};
});
