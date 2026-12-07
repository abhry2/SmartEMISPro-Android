async function pullLiveAttendance(tx,template){
  const route='/Student/Attendance/AddAttendanceToMyStudents';
  const valid=()=>location.origin==='https://emis.unrwa.org' && location.pathname.replace(/\/$/,'')===route && window.__smartEmisAndroidExport===tx;
  const clean=x=>String(x??'').replace(/\s+/g,' ').trim();
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  function phase(code, message){tx.phase='ATTENDANCE_'+code;tx.stage=message;}
  const fail=()=>{throw Error('تعذر تأكيد سياق يوم الغياب؛ لم يُنشأ دفتر جزئي.');};
  function controlValue(el){
    if(!el)return '';
    const value=clean(el.value);
    const label=clean(el.tagName==='SELECT'?el.selectedOptions[0]?.textContent:value);
    return !value||value==='0'||/اختر|اختيار|select/i.test(label)?'':label;
  }
  function context(){
    const inputs=[...document.querySelectorAll('input:not([type=hidden]),select')].filter(el=>
      !el.closest('table,[hidden]') && !el.hidden && !['button','submit','search','date','checkbox','radio'].includes(el.type)
      && !/^Leave(From|To)$/i.test(el.id));
    function control(kind,excluded){
      const scored=inputs.filter(el=>el!==excluded).map(el=>{
        const label=clean([el.id,el.name,el.placeholder,el.labels?.[0]?.textContent,
          el.closest('.form-group')?.querySelector('label')?.textContent].join(' '));
        const value=controlValue(el);
        if (/search|بحث|date|تاريخ/i.test(label))return {el,score:0};
        const grade=/^الصف\s+/.test(value);
        const named=kind==='grade'?/grade|الصف/i.test(label):/section|الشعبة/i.test(label);
        const score=kind==='grade'?(grade?150:0)+(named?70:0)
          :grade?0:(named?150:0)+(el.readOnly && /^(?:[أ-يA-Za-z]{1,3})$/.test(value)?40:0);
        return {el,score,value};
      }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
      return scored[0]&&(!scored[1]||scored[0].score>scored[1].score)?scored[0]:null;
    }
    const g=control('grade'),s=control('section',g?.el);
    let section=s?.value;
    if(!section && (!s || s.el.tagName!=='SELECT' || g?.value===section)){
      const tables=[...document.querySelectorAll('table')].filter(t=>t.querySelector('a[href*="/Student/Home/StudentProfile/"]'));
      if(tables.length===1){
        const header=[...tables[0].rows].find(tr=>tr.querySelector('th'));
        const cols=header?[...header.cells].map((c,i)=>/شعب|section|class/i.test(c.textContent)?i:-1).filter(i=>i>=0):[];
        const labels=cols.length===1?[...new Set([...tables[0].rows].filter(tr=>tr.querySelector('a[href*="/Student/Home/StudentProfile/"]')).map(tr=>clean(tr.cells[cols[0]]?.textContent)))]:[];
        if(labels.length===1)section=labels[0];
      }
    }
    const years=[...new Set([...document.querySelectorAll('a[href="/"]')].map(a=>clean(a.textContent).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[\u200e\u200f]/g,'')).map(x=>/^(20\d\d)\s*[-–—/]\s*(20\d\d)$/.exec(x)).filter(Boolean).map(m=>m[1]+'-'+m[2]))];
    const school=clean(document.querySelector('.profile-data .profile-data-title')?.textContent);
    const teacher=clean(document.querySelector('.profile-data-name')?.textContent);
    return {grade:g?.value,section,sectionEl:s?.el,year:years.length===1?years[0]:'',school,teacher};
  }
  function roster(){
    const tables=[...document.querySelectorAll('table')].map(t=>[...t.querySelectorAll('a[href*="/Student/Home/StudentProfile/"]')]).filter(a=>a.length);
    if(tables.length!==1)return '';
    const ids=tables[0].map(a=>a.origin===location.origin && /^\/Student\/Home\/StudentProfile\/(\d+)\/?$/.exec(a.pathname)?.[1]);
    if(ids.some(id=>!id)||new Set(ids).size!==ids.length)return '';
    return JSON.stringify(ids.sort());
  }
  function normalizeDate(value){
    const raw=clean(value).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    const iso=/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(raw);
    const dmy=/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(raw);
    const a=iso?[iso[3],iso[2],iso[1]]:dmy?.slice(1);
    return a?[a[0].padStart(2,'0'),a[1].padStart(2,'0'),a[2]].join('/'):'';
  }
  if(!valid())fail();
  phase('WAIT_ROSTER','جارٍ قراءة شعبة مربي الصف وكشف الغياب…');
  let base;
  for(let i=0;i<48;i++){
    if(!valid())fail();
    base=context();
    if(base.grade && base.section && base.year && base.teacher && roster() && window.jQuery?.fn?.datepicker)break;
    if(!base.section && base.sectionEl?.options?.length>1)phase('SELECT_SECTION','اختر الشعبة مرة واحدة من قائمة EMIS الظاهرة.');
    await wait(250);
  }
  const original=roster(),from=document.querySelector('#LeaveFrom'),to=document.querySelector('#LeaveTo');
  if(!original||!base.grade||!base.section||!base.teacher||!base.year||!from||!to||!window.jQuery?.fn?.datepicker){
    const missing=!from||!to||!window.jQuery?.fn?.datepicker?'PICKER':!base.section?'SECTION':!base.grade?'GRADE':!base.year?'YEAR':!base.teacher?'IDENTITY':'ROSTER';
    phase('START_'+missing,'تعذّر بدء سحب الغياب: لم يتأكد كشف الشعبة أو تقويم الغياب. راجع سجل السحب والرفع.');
    fail();
  }
  const [y,z]=base.year.split('-').map(Number);
  if(z!==y+1)fail();
  const start=y+'-08-23', end=z+'-01-04', now=new Date();
  const today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
  const fullSemester=AttendanceWorkbook.dates('semester1',start,end);
  const days=fullSemester.filter(day=>day<=today);
  if(!days.length){phase('NO_DUE_DAYS','لا توجد أيام دراسية مستحقة ضمن الفصل الأول.');fail();}
  tx.semesterTotal=fullSemester.length;
  tx.total=days.length;
  tx.done=0;
  const jq=window.jQuery, observer=jq(document);
  // jQuery JSONP can complete without document-level global AJAX events.
  // Observe the existing request, without changing its options or issuing one.
  let observePrefilter=null;
  if(typeof jq.ajaxPrefilter==='function')jq.ajaxPrefilter((options,original,xhr)=>{
    observePrefilter?.(options,original,xhr);
  });
  let afterConfirmedHoliday=false;
  function stable(allowNoSection=false){
    const c=context();
    const sameSection=base.section===c.section || (allowNoSection && !c.section && !base.sectionEl && !c.sectionEl);
    return valid() && sameSection && ['grade','year','school','teacher'].every(k=>base[k]===c[k]);
  }
  function officialAlerts(){
    const cleanArabic=x=>clean(x).replace(/[إأآ]/g,'ا').replace(/[\u064b-\u065f]/g,'');
    return [...document.querySelectorAll('.alert,[role="alert"]')].filter(e=>
      !e.hidden && !e.closest('[hidden]') && (e.getClientRects().length>0 || e.ownerDocument.defaultView?.getComputedStyle(e).display!=='none')
      && /(?:عطلة\s+رسمية|اجازة\s+(?:رسمية|فصلية)|تم\s+ادراج.*(?:عطلة|اجازة))/.test(cleanArabic(e.textContent)));
  }
  function factory(){
    let sent=false, retry=0,nativeRetry=0,lookupSeen=false,dateConflict=false,chosenDate=null;
    const page={path:route,from,to,timeoutMs:16000,normalizeDate,confirm:()=>null,close(){clearTimeout(retry);clearTimeout(nativeRetry);observePrefilter=null;observer.off('.smartLivePull');},
      setDate(iso){
        const [yy,mm,dd]=iso.split('-').map(Number);
        chosenDate=new Date(yy,mm-1,dd);
        const expected=iso.split('-').reverse().join('/');
        jq(from).datepicker('setDate',chosenDate);
        const expectedFields=()=>stable(afterConfirmedHoliday)&&normalizeDate(from.value)===expected&&normalizeDate(to.value)===expected;
        if(!sent)retry=setTimeout(()=>{
          if(sent||!expectedFields())return;
          page.changeDate();
          if(!sent)nativeRetry=setTimeout(()=>{
            if(!sent&&expectedFields())from.dispatchEvent(new Event('change',{bubbles:true}));
          },700);
        },700);
      },
      changeDate(){
        const event=typeof jq.Event==='function'&&chosenDate?jq.Event('changeDate',{date:chosenDate,dates:[chosenDate]}):'changeDate';
        jq(from).trigger(event);
      },
      read(date,section){
        if(!stable(afterConfirmedHoliday))fail();
        const previousAlerts=new Map(officialAlerts().map(e=>[e,clean(e.textContent)]));
        phase('CHANGE_DATE','جارٍ الانتقال لتاريخ '+date+'…');
        sent=false;lookupSeen=false;dateConflict=false;
        const requested={date,section,grade:base.grade,academicYear:base.year,period:'1'};
        const displayDate=date.split('-').reverse().join('/');
        const moved=normalizeDate(from.value)!==displayDate;
        let active=null,confirmed=null;
        page.confirm=token=>token===active && stable(confirmed?.holiday===true)?confirmed:null;
        page.observe=fn=>{
          function info(settings,original){
            let url;
            try{url=new URL(settings?.url||original?.url||'',location.href);}catch(_){return null;}
            const path='/lookup/sectionstudentattendancegradeleader';
            if(url.origin!==location.origin||!url.pathname.replace(/\/+$/,'').toLowerCase().endsWith(path))return null;
            lookupSeen=true;
            const values=new Map([['date',[]],['dateto',[]]]);
            function list(data){
              if(typeof data==='string')return new URLSearchParams(data);
              return Object.entries(data||{});
            }
            for(const params of [url.searchParams,list(settings?.data),list(original?.data)]){
              for(const [k,v] of params){
                const key=k.toLowerCase();
                if(values.has(key))values.get(key).push(normalizeDate(v));
              }
            }
            const single=k=>{
              const a=values.get(k),distinct=new Set(a);
              if(a.length && (distinct.size!==1||!a[0]))dateConflict=true;
              return a.length && distinct.size===1 ? a[0] : '';
            };
            return {path,date:single('date'),dateTo:single('dateto')};
          }
          function register(xhr,request){
            if(!request||!valid()||request.date!==displayDate||request.dateTo!==displayDate)return false;
            if(xhr===active)return true;
            sent=true;active=xhr;confirmed=null;
            phase('WAIT_DAY','جارٍ انتظار كشف الغياب ليوم '+date+'…');
            fn('send',xhr,request);
            return true;
          }
          function success(xhr,request,body){
            if(xhr!==active||!request||!valid())return;
            const code=body?.Message==null?null:Number(body.Message);
            const data=Array.isArray(body?.Data)?body.Data.map(r=>({...r,Section:clean(r.Section),
              HasRecord:r.HasRecord==='true'?true:r.HasRecord==='false'?false:r.HasRecord,
              ReasonId:Number(r.ReasonId)})):null;
            const normalizedMessage=code==null?0:code;
            const exactFields=()=>normalizeDate(from.value)===displayDate && normalizeDate(to.value)===displayDate;
            function finalize(useBanner=false){
              if(xhr!==active||!valid())return;
              const holiday=[2,3,4].includes(code) || (useBanner && (!data||!data.length) &&
                officialAlerts().some(el=>previousAlerts.get(el)!==clean(el.textContent)));
              if(holiday && stable(true) && exactFields()){
                confirmed={...requested,holiday:true};
                fn('success',xhr,request,{Data:[],Message:normalizedMessage,holiday:true});
                return;
              }
              const ids=data?data.map(r=>String(r.ID)).sort():[];
              if(stable() && original===JSON.stringify(ids) && data.every(r=>r.Section===section))confirmed={...requested};
              fn('success',xhr,request,{Data:data,Message:normalizedMessage,writable:body?.Message===0 || body?.Message==='0'});
            }
            if(![2,3,4].includes(code) && (!data || !data.length)){
              // A new official banner may be painted by the page's completion handler.
              setTimeout(()=>finalize(true),250);
            }else finalize();
          }
          observePrefilter=(settings,originalSettings,xhr)=>{
            const request=info(settings,originalSettings);
            if(typeof xhr?.done!=='function'||!register(xhr,request))return;
            xhr.done(body=>setTimeout(()=>{if(page.confirm)success(xhr,request,body);},0));
          };
          observer.on('ajaxSend.smartLivePull',(_,xhr,settings)=>register(xhr,info(settings)));
          observer.on('ajaxSuccess.smartLivePull',(_,xhr,settings,body)=>{
            const request=info(settings);
            // The Chrome extension listens to completion, not just send.
            // Without an observed send, accept only a newly shown date and the exact one-day lookup.
            if(!active && moved && stable(afterConfirmedHoliday || [2,3,4].includes(Number(body?.Message))) && normalizeDate(from.value)===displayDate &&
                normalizeDate(to.value)===displayDate)register(xhr,request);
            success(xhr,request,body);
          });
          return ()=>{active=null;page.close();};
        };
        return readAttendanceDay(page,requested).then(reply=>{afterConfirmedHoliday=reply.holiday===true;return reply;}).catch(e=>{
          const shown=normalizeDate(from.value)===displayDate;
          const code=sent?'DAY_UNCONFIRMED':!shown?'PICKER_UNCHANGED':dateConflict?'LOOKUP_CONFLICT':lookupSeen?'LOOKUP_WRONG_RANGE':'LOOKUP_NOT_OBSERVED';
          phase(code,sent?'توقّف سحب الغياب: لم يتأكد كشف يوم '+date+'.':shown?'تغيّر التاريخ إلى '+date+'، لكن لم يتأكد طلب الغياب.':'تعذّر تغيير تاريخ الغياب إلى '+date+'.');
          throw e;
        });
      }
    };
    return page;
  }
  if(tx.accountHash)phase('IDENTITY_CHECK','جارٍ التحقق من حساب المعلم وكشف الشعبة قبل تبديل الأيام…');
  let binding='';
  if(tx.accountHash && !globalThis.crypto?.subtle){phase('IDENTITY_UNKNOWN','تعذرت مطابقة بصمة الحساب الحالية. لم يبدأ السحب.');fail();}
  if(tx.accountHash && base.school && !/^(?:المدرسة|مدرسة|المعلم|معلم|teacher|school|غير محدد|اختر المدرسة)$/i.test(base.school) && base.school!==base.teacher && document.querySelectorAll('.profile-data .profile-data-title').length===1){
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['attendance-v1',tx.accountHash,base.school.normalize('NFC')])));
    binding=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  }
  const legacyBinding=binding;
  if(tx.accountHash){
    const scope=['attendance-v2',tx.accountHash,base.year,base.grade,base.section,JSON.parse(original)];
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(scope)));
    binding=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  }
  const currentScopeBinding=binding;
  if(tx.fileMeta){
    const f=tx.fileMeta;
    if(!binding||!stable()){phase('IDENTITY_UNKNOWN','تعذّر التحقق من سياق الحساب الحالي.');fail();}
    if(f.teacher!==base.teacher || (f.account && f.account!==tx.accountHash)){
      phase('OTHER_ACCOUNT','الدفتر يعود لمعلم أو حساب مختلف.');fail();
    }
    if(!f.account && !legacyBinding){phase('IDENTITY_UNKNOWN','تعذّر التحقق من مدرسة دفتر 0.6.0 في الجلسة الحالية. اسحب دفترًا جديدًا.');fail();}
    const expected=f.account?binding:legacyBinding;
    if(f.binding!==expected || JSON.stringify(f.scope)!==JSON.stringify([base.grade,base.section,'1',base.year]) || JSON.stringify(f.roster)!==original){
      phase('SCOPE_MISMATCH','الدفتر لا يطابق حساب الجلسة أو الصف أو الشعبة أو كشف الطلاب.');fail();
    }
    binding=expected;
    if(!f.dates.length){tx.state='empty';return;}
    if(!f.dates.every(d=>days.includes(d))){phase('DATE_INVALID','تاريخ في الملف خارج الفترة المتاحة.');fail();}
  }
  if(tx.job){
    const job=tx.job;
    if(!binding || (binding!==job.binding && (!legacyBinding || legacyBinding!==job.binding)) || !stable() || job.grade!==base.grade || job.section!==base.section ||
       job.academicYear!==base.year || job.period!=='1' || !days.includes(job.date))fail();
    const page=factory();
    try{
      const reply=await page.read(job.date,job.section);
      if(reply.holiday || !stable())fail();
      const current=new Map(reply.rows.map(r=>[r.studentId,r.code]));
      if(job.verify){
        if(!job.rows.every(r=>current.get(r.studentId)===r.after))fail();
        tx.state='verified';
      }else{
        if(!reply.writable || !job.rows.every(r=>current.get(r.studentId)===r.before))fail();
        submitAttendanceForm(job,reply,stable,()=>{tx.mutationStarted=true;});
        tx.state='clicked';
      }
    }finally{page.close();}
    return;
  }
  phase('RUNNING','جارٍ سحب غياب الفصل…');
  const snapshots=await collectAttendanceMonths(tx.fileMeta?tx.fileMeta.dates:days,[base.section],factory,(done,total,last)=>{tx.done=done;tx.total=total;phase(last?.holiday?'HOLIDAY_CONFIRMED':'DAY_CONFIRMED',last?.holiday?'تم تجاوز عطلة رسمية':'سحب غياب الفصل');},1);
  if(!stable(afterConfirmedHoliday))fail();
  phase('MAKE_EXCEL','جارٍ تجهيز دفتر غياب الفصل…');
  const books=AttendanceWorkbook.group(snapshots);
  if(tx.importPreview){
    const locked=snapshots.filter(s=>s.holiday || s.writable!==true).map(s=>s.requested.date);
    const bytes=new TextEncoder().encode(JSON.stringify({books,teacher:base.teacher,locked,binding,currentScopeBinding,selective:!!tx.fileMeta}));
    let data='';
    for(let i=0;i<bytes.length;i+=16384)data+=String.fromCharCode(...bytes.subarray(i,i+16384));
    tx.base64=btoa(data);tx.state='ready';return;
  }
  const {bytes}=await SmartEmisAttendanceExcel.exportAttendanceWorkbook({books,binding,account:tx.accountHash,teacherName:base.teacher,academicYear:base.year,scope:'semester1'},template);
  if(!stable(afterConfirmedHoliday))fail();
  let binary='';
  for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
  const grade=/^الصف\s/.test(base.grade)?base.grade:'الصف '+base.grade;
  const section=/^الشعبة\s/.test(base.section)?base.section:'الشعبة '+base.section;
  tx.filename=('غياب_'+grade+'_'+section+'_'+base.teacher).replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g,'_')+'.xlsx';
  tx.base64=btoa(binary);tx.state='ready';
}
