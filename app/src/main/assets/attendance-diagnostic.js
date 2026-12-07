(() => {
  const here = () => location.origin === 'https://emis.unrwa.org' && location.pathname.startsWith('/Student/Attendance/');
  if (!here()) return {code:'PAGE'};
  const slot = '__smartEmisAttendanceDiagnostic';
  if (typeof window[slot] === 'function') return window[slot]();
  if (typeof window.jQuery !== 'function') return {code:'NO_OBSERVER'};
  const events = window.jQuery(document);
  if (typeof events.on !== 'function' || typeof events.off !== 'function') return {code:'NO_OBSERVER'};
  function date(raw) {
    const s = String(raw || '').trim().replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
    const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
    const n = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
    const parts = m ? m.slice(1) : n ? [n[3],n[2],n[1]] : [];
    if (!parts.length) return '';
    const iso=parts.map(v=>v.padStart(2,'0')).join('-');
    const parsed=new Date(iso+'T00:00:00Z');
    return Number.isFinite(+parsed) && parsed.toISOString().slice(0,10)===iso ? iso : '';
  }
  function controls() {
    const options = [...document.querySelectorAll('select')];
    function one(pattern) {
      const found=options.filter(s=>pattern.test(s.id));
      return found.length===1 ? found[0].value : '';
    }
    return [one(/grades?$/i),one(/section/i),date(document.querySelector('#LeaveFrom')?.value)];
  }
  let generation=0, sequence=0, code='WAIT', result=null;
  const requests=new WeakMap();
  function reset(){generation++;result=null;code='CHANGED';}
  function endpoint(settings){
    try {
      const url=new URL(settings.url,location.href);
      return url.origin===location.origin && /\/lookup\/SectionStudentAttendanceGradeLeader\/?$/i.test(url.pathname) ? url : null;
    } catch { return null; }
  }
  events.on('ajaxSend.smartAttendanceDiag',(_,xhr,settings)=>{
    const url=endpoint(settings);
    if (!url) return;
    result=null;code='WAIT';
    const params=new URLSearchParams(url.search);
    const supplied=typeof settings.data==='string'? new URLSearchParams(settings.data) : Object.entries(settings.data||{});
    for(const [k,v] of supplied) if(k==='date'||k==='dateTo') params.append(k,v);
    const dates=['date','dateTo'].map(k=>params.getAll(k).length===1?date(params.get(k)):'');
    requests.set(xhr,{generation,sequence:++sequence,controls:controls(),dates});
  });
  events.on('ajaxSuccess.smartAttendanceDiag',(_,xhr,settings,body)=>{
    const req=requests.get(xhr);
    if(!req || !endpoint(settings) || req.sequence!==sequence || req.generation!==generation) return;
    const now=controls();
    if(!here() || now.some((v,i)=>v!==req.controls[i])) {reset();return;}
    if(!now[2] || req.dates.some(v=>v!==now[2])) {code='DATE';return;}
    if(!Array.isArray(body?.Data)) {code='NO_ROWS';return;}
    result={controls:now,count:body.Data.length};
    code='DATE_MATCH';
  });
  const change=e=>{if(e.target?.matches?.('select,#LeaveFrom,#LeaveTo')) reset();};
  document.addEventListener('input',change,true);
  document.addEventListener('change',change,true);
  function stop(){
    clearTimeout(timer);
    events.off('.smartAttendanceDiag');
    document.removeEventListener('input',change,true);
    document.removeEventListener('change',change,true);
    window.removeEventListener('pagehide',stop);
    delete window[slot];
  }
  const timer=setTimeout(stop,120000);
  window.addEventListener('pagehide',stop,{once:true});
  window[slot]=()=>{
    if(result && controls().some((v,i)=>v!==result.controls[i])) reset();
    const safe=result ? {code,count:result.count,gradeControl:!!result.controls[0],sectionControl:!!result.controls[1]} : {code};
    stop();
    return safe;
  };
  return {code:'ARMED'};
})()
