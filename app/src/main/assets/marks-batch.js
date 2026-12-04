// Collects supported assessments using the same read-only selection change as EMIS.
(() => {
  const selectors = ['School', 'Grades', 'Section', 'Subject', 'ReportType'];
  const cols = new Set(['C', 'D', 'E', 'G', 'H', 'I']);
  const excluded = /^(?:الإكمال|الاكمال|إكمال|اكمال)$/u;
  const clean = v => String(v ?? '').replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const node = id => document.getElementById(id);
  const selected = el => el?.options?.[el.selectedIndex];
  const selection = el => el?.tagName === 'SELECT' && !!selected(el) && !selected(el).disabled && !/^(?:0|-1)?$/.test(el.value);
  const table = () => node('std_list')?.querySelector('#assessment_std_list') || node('std_list')?.querySelector('table') || null;
  const context = () => JSON.stringify(selectors.map(id => {
    const el = node(id);
    return [id, el?.value ?? null, clean(selected(el)?.textContent)];
  }));
  const options = el => [...el.options]
    .filter(o => !o.disabled && !o.closest('optgroup[disabled]') && !/^(?:0|-1)?$/.test(o.value) && clean(o.textContent))
    .map(o => ({ value: o.value, label: clean(o.textContent) }));
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const deadline = 11500;

  function choose(el,value) {
    // A native bubbling event reaches both browser listeners and jQuery handlers.
    // Calling .trigger() as well would risk two competing cascade responses.
    el.value = value;
    const syncPicker=()=>{
      try {
        const picker=typeof window.jQuery==='function' && window.jQuery(el);
        if(typeof picker?.selectpicker==='function')picker.selectpicker('refresh');
      } catch (_) {}
    };
    syncPicker();
    el.dispatchEvent(new Event('input', {bubbles:true}));
    el.dispatchEvent(new Event('change', {bubbles:true}));
    syncPicker();
  }

  const scopeWords={Grades:['grade','grades','gradeid','gradesid'],Section:['section','sections','sectionid','sectionsid'],
    Subject:['subject','subjects','subjectid','subjectsid'],Assessments:['assessment','assessments']};
  const listPhases={Grades:'GRADES',Section:'SECTIONS',Subject:'SUBJECTS',Assessments:'ASSESSMENTS'};

  // Evidence for identical in-place lists: a same-origin, child-specific request sent
  // synchronously by this selection, naming the chosen parent value, returned the
  // exact current child options. We don't reuse a list just because a request ended.
  function scopedListRequest(optionsNow,id,value,child) {
    const pending=new Set(); let dispatching=false, latest=null, target=null;
    const settingsKey=str=>String(str).toLowerCase().replace(/[^a-z]/g,'');
    const sameValue=(params,names)=>[...params].some(([k,v])=>names.includes(settingsKey(k))&&String(v)===value);
    const matchesRequest=settings=>{
      try {
        const u=new URL(settings?.url,location.href);
        if(u.origin!==location.origin||!scopeWords[child].some(word=>settingsKey(u.pathname).includes(word)))return false;
        if(sameValue(u.searchParams,scopeWords[id]))return true;
        const data=settings?.data;
        if(typeof data==='string') {
          if(sameValue(new URLSearchParams(data),scopeWords[id]))return true;
          if(data.trim().startsWith('{'))return sameValue(Object.entries(JSON.parse(data)),scopeWords[id]);
        }
        return data && typeof data==='object' && sameValue(Object.entries(data),scopeWords[id]);
      }catch(_){return false;}
    };
    const responseKey=json=>{
      // Only accept an option array, optionally in a known single-level wrapper.
      const rows=Array.isArray(json)?json:json?.items??json?.data??json?.result;
      if(!Array.isArray(rows)||rows.length===0||rows.length>1000)return null;
      const out=[];
      for(const opt of rows){
        if(!opt||typeof opt!=='object')return null;
        const row=Object.fromEntries(Object.entries(opt).map(([k,v])=>[settingsKey(k),v]));
        const key=row.value??row.id??scopeWords[child].map(a=>row[a]).find(a=>a!=null);
        const label=row.text??row.name??row.label??row.title;
        if((typeof key!=='string'&&typeof key!=='number')||typeof label!=='string')return null;
        if(/^(?:0|-1)?$/.test(String(key)))continue;
        if(!clean(label))return null;
        out.push({value:String(key),label:clean(label)});
      }
      return out.length?JSON.stringify(out):null;
    };
    function send(_event,xhr,settings){
      if(dispatching&&matchesRequest(settings))pending.add(xhr);
    }
    function success(_event,xhr,_settings,body){
      if(!pending.has(xhr))return;
      let json=body??xhr.responseJSON;
      if(typeof json==='string'){try{json=JSON.parse(json);}catch(_){return;}}
      latest=responseKey(json);
    }
    function complete(_event,xhr){pending.delete(xhr);}
    try {
      target=typeof window.jQuery==='function'?window.jQuery(document):null;
      if(typeof target?.on==='function'&&typeof target?.off==='function') {
        target.on('ajaxSend.smartEmisScoped',send);
        target.on('ajaxSuccess.smartEmisScoped',success);
        target.on('ajaxComplete.smartEmisScoped',complete);
      }
    } catch (_) {}
    return {
      choose(fn){dispatching=true;try{return fn();}finally{dispatching=false;}},
      busy:()=>pending.size>0,
      confirms:()=>latest!==null&&latest===optionsNow(),
      stop(){
        try{
          target?.off?.('ajaxSend.smartEmisScoped',send);
          target?.off?.('ajaxSuccess.smartEmisScoped',success);
          target?.off?.('ajaxComplete.smartEmisScoped',complete);
        }catch(_){}
      }
    };
  }

  function hasUnsavedMarks(visible) {
    if (!visible) return false;
    const headings = [...(visible.tHead?.rows[visible.tHead.rows.length-1]?.cells||[])].map(c=>clean(c.textContent));
    const entered= headings.findIndex(t=>/درج|علام|mark|grade|score/i.test(t) && !/اخر|آخر|محفوظ|عليا|قصوى|max|last.*saved/i.test(t));
    const absence= headings.findIndex(t=>/غياب|absen/i.test(t));
    const saved= headings.findIndex(t=>/[اآ]خر.*درج.*محفوظ|last.*saved.*(?:grade|mark)/i.test(t));
    const digits = v => clean(v).normalize('NFKC').replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٫,،]/g,'.');
    const input = td => [...(td?.querySelectorAll('input:not([type]),input[type=number],input[type=text]')||[])]
      .filter(x=>!x.readOnly&&!x.disabled&&!x.hidden&&!/غياب|absen|student|طالب|(?:^|[_-])id(?:$|[_-])/i.test(x.name+' '+x.id));
    return [...visible.rows].some(row=>{
      if (!row.querySelector('a[href*="/Student/Home/StudentProfile/"]')) return false;
      const absentBox = absence>=0 && row.cells[absence]?.querySelector('input[type=checkbox]');
      if(absentBox && !absentBox.disabled && absentBox.checked!==absentBox.defaultChecked)return true;
      // A default/current field difference is direct evidence of a local edit when
      // the last-saved column is missing; compare saved values when present.
      const fields=entered>=0?input(row.cells[entered]):[...row.cells].flatMap(input);
      if(fields.length!==1)return false;
      const f=fields[0], value=digits(f.value), initial=digits(f.defaultValue);
      const last=saved>=0?digits(row.cells[saved]?.textContent):'';
      const equivalent=(a,b)=>a===b||(/^\d+(?:\.\d+)?$/.test(a)&&/^\d+(?:\.\d+)?$/.test(b)&&Number(a)===Number(b));
      if(value&&saved>=0&&/^\d+(?:\.\d+)?$/.test(last)) return !equivalent(value,last);
      return !equivalent(value,initial);
    });
  }

  // Observes only row requests issued by this exact export selection. A request
  // alone never proves freshness: the footer/header/rows still need DOM evidence.
  function scopedRowsRequest(opt, select) {
    const pending=new Set();
    let dispatching=false,target=null;
    const normalizedKey=x=>String(x).toLowerCase().replace(/[^a-z]/g,'');
    const aliases=new Set(['assessment','assessments','assessmentid','assessmentsid','assessmenttypeid','evaluationid',
      normalizedKey(select.id),normalizedKey(select.name)]);
    aliases.delete('');
    const match=settings=>{
      try{
        const route=new URL(settings?.url,location.href);
        if(route.origin!==location.origin||!/mark|student|grade/i.test(route.pathname)||/save|submit|update|delete/i.test(route.pathname))return false;
        const entries=[...route.searchParams];
        const data=settings?.data;
        if(typeof data==='string'){
          if(data.trim().startsWith('{'))entries.push(...Object.entries(JSON.parse(data)));
          else entries.push(...new URLSearchParams(data));
        }else if(data&&typeof data==='object')entries.push(...Object.entries(data));
        const values=entries.filter(([k])=>aliases.has(normalizedKey(k))).map(([,v])=>String(v));
        return values.length>0 && values.every(v=>v===opt.value);
      }catch(_){return false;}
    };
    const send=(_ev,xhr,settings)=>{if(dispatching&&match(settings))pending.add(xhr)};
    const complete=(_ev,xhr)=>pending.delete(xhr);
    try{
      target=typeof window.jQuery==='function'?window.jQuery(document):null;
      target?.on?.('ajaxSend.smartEmisRows',send);
      target?.on?.('ajaxComplete.smartEmisRows',complete);
    }catch(_){}
    return {
      trigger(fn){dispatching=true;try{fn();}finally{dispatching=false;}},
      busy:()=>pending.size>0,
      disconnect(){
        try{target?.off?.('ajaxSend.smartEmisRows',send);target?.off?.('ajaxComplete.smartEmisRows',complete);}catch(_){}
      }
    };
  }

  async function collect(assessmentColumn, isCancelled = () => false, onProgress = () => {}, cascade = false, diagnostic = () => {}, onlyAssessment = null, wholeExport = false) {
    const checkCancel = () => { if (isCancelled()) throw new Error('تم إلغاء سحب التقييمات.'); };
    if (typeof assessmentColumn !== 'function' || typeof window.__smartEmisReadCurrentAssessment !== 'function' ||
        location.origin !== 'https://emis.unrwa.org' ||
        !/^\/student\/assessment\/filltaughtstudentmarks\/?$/i.test(location.pathname))
      throw new Error('افتح صفحة إدخال العلامات في EMIS أولًا.');
    const el = node('Assessments');
    if (el?.tagName !== 'SELECT' || el.disabled || !['Grades','Section','Subject'].every(id => selection(node(id))))
      throw new Error('اختَر الصف والشعبة والمادة، وانتظر قائمة التقييمات.');
    const base = context(), all = options(el), opts = all.filter(o => !excluded.test(o.label));
    const optionKey = JSON.stringify(all);
    const occupied = new Set();
    if (!opts.length || opts.length > 6) throw new Error('قائمة التقييمات لا تطابق دفتر العلامات.');
    for (const opt of opts) {
      const col = assessmentColumn(opt.label);
      if (!cols.has(col) || occupied.has(col) || all.filter(o => o.value === opt.value).length !== 1)
        throw new Error('توقف السحب: تقييم غير معروف أو مكرر في القائمة.');
      occupied.add(col);
    }
    // Start with the currently selected assessment where possible; the table is still
    // re-requested and must present the same freshness evidence as every other assessment.
    if(onlyAssessment!==null){
      const wanted=opts.find(o=>o.label===onlyAssessment);
      if(!wanted)throw Error('التقييم المطلوب غير موجود في قائمة EMIS.');
      opts.splice(0,opts.length,wanted);
    }
    const first = opts.findIndex(o=>o.value === el.value);
    if (!cascade) {
      if (first < 0) throw new Error('اختَر تقييمًا معتمدًا وانتظر ظهور جدول العلامات قبل السحب.');
      if (first) opts.unshift(opts.splice(first, 1)[0]);
      const initial = window.__smartEmisReadCurrentAssessment(assessmentColumn);
      if (initial?.error || !initial?.books?.[0]) throw new Error(initial?.error || 'انتظر ظهور جدول العلامات قبل السحب.');
    }
    const checkContext = opt => {
      checkCancel();
      if (context() !== base || el !== node('Assessments') ||
          JSON.stringify(options(el)) !== optionKey ||
          (opt && (el.value !== opt.value || clean(selected(el)?.textContent) !== opt.label)))
        throw new Error('توقف السحب لأن اختيار الصف أو الشعبة أو المادة أو التقييم تغيّر.');
    };
    let meta = null, book = null, roster = null;
    const empty=[];
    let completed=0;
    onProgress(0, opts.length);

    for (const opt of opts) {
      checkContext();
      diagnostic('CHOOSE_ASSESSMENT',completed+1,opts.length);
      let got=null, noData=false, lastError='';
      const rowRequest=wholeExport?scopedRowsRequest(opt,el):null;
      try {
      for(let attempt=0;attempt<(wholeExport?2:1);attempt++){
      checkContext(attempt?opt:null);
      const old = table(), oldBox = node('std_list'), oldBoxText = clean(oldBox?.textContent);
      if (hasUnsavedMarks(old)) throw new Error('قد توجد علامات معدّلة لم تُحفظ. راجعها واحفظ تغييراتك من EMIS قبل سحب جميع التقييمات.');
      if(attempt) diagnostic('ROWS_RETRY',completed+1,opts.length);
      const oldRows = old ? [...old.rows] : [];
      // Watch the document because EMIS can replace the entire std_list element.
      // Ignore unrelated changes, transient loading nodes and focus/class mutations.
      let rewritten = false, boxRewritten = false;
      const meaningful = n => n.nodeType === 1 && (
        n.matches('table,thead,tbody,tr,th,td,input') ||
        !!n.querySelector('table,thead,tbody,tr,th,td,input')
      );
      const observer = new MutationObserver(records => {
        const currentBox=node('std_list');
        if(currentBox===oldBox && currentBox && records.some(r=>r.type==='childList' &&
            (r.target===currentBox||currentBox.contains(r.target)) &&
            [...r.addedNodes,...r.removedNodes].some(n=>/no data available|لا توجد بيانات|لا يوجد بيانات/i.test(clean(n.textContent)))))
          boxRewritten=true;
        const live = table();
        if (!live || live !== old) return;
        for (const rec of records) {
          if (!live.contains(rec.target)) continue;
          if (rec.type === 'childList' && ([...rec.addedNodes,...rec.removedNodes].some(meaningful) ||
              (rec.target.matches?.('th,td') && [...rec.addedNodes,...rec.removedNodes].some(n=>n.nodeType===3 && clean(n.textContent)))))
            rewritten = true;
          if (rec.type === 'attributes' && rec.attributeName === 'value' && rec.target.matches('input') &&
              rec.oldValue !== rec.target.getAttribute('value')) rewritten = true;
          if (rec.type === 'characterData' && rec.target.parentElement?.closest('th,td') &&
              rec.oldValue !== rec.target.data) rewritten = true;
        }
      });
      observer.observe(document.documentElement, {
        subtree:true, childList:true, characterData:true, characterDataOldValue:true,
        attributes:true, attributeFilter:['value'], attributeOldValue:true
      });
      let dataKey='', hits=0;
      try {
        // Same assessment and current context only; do not visit a different
        // evaluation to coax the page into refreshing. Drop all prior evidence.
        if(rowRequest)rowRequest.trigger(()=>choose(el,opt.value));
        else choose(el,opt.value);
        diagnostic('WAIT_ROWS',completed+1,opts.length);
        const started=Date.now(),normal=started+deadline,bounded=started+(wholeExport?27000:deadline);
        let extended=false;
        while (true) {
          checkContext(opt);
          const now=Date.now();
          if(wholeExport && (document.visibilityState==='hidden'||rowRequest.busy())) extended=true;
          if(now>(extended?bounded:normal)) break;
          const live = table();
          // Value/row changes or a replaced table can be accepted once the full read is stable;
          // selector value alone is NEVER evidence that the new assessment reached the table.
          const fresh = live && (live !== old || rewritten || [...live.rows].some(r=>!oldRows.includes(r)));
          const box=node('std_list'), boxText=clean(box?.textContent);
          const noRows=!live?.querySelector('a[href*="/Student/Home/StudentProfile/"]');
          const clearlyEmpty=cascade && noRows && /no data available|لا توجد بيانات|لا يوجد بيانات/i.test(boxText) &&
            (fresh || boxRewritten || box!==oldBox || boxText!==oldBoxText);
          if(rowRequest?.busy()){
            // A still-live request could replace even convincing-looking rows.
            hits=0; dataKey=''; await sleep(150); continue;
          }
          if (clearlyEmpty) {
            const key='NO_DATA:'+boxText;
            hits=key===dataKey?hits+1:1;
            dataKey=key;
            if(hits>=3){ noData=true; break; }
          } else if (fresh) {
            const current = window.__smartEmisReadCurrentAssessment(assessmentColumn);
            if (current?.error) { lastError = current.error; hits=0; dataKey=''; }
            else {
              const one=current?.books?.[0], max=one?.assessmentMaxMarks?.[opt.label];
              if (!one || one.assessments?.length!==1 || one.assessments[0]!==opt.label ||
                  !Number.isFinite(max) || max<=0 || !one.students?.length)
                throw new Error('توقف السحب: تعذر مطابقة التقييم مع الجدول أو قراءة حدّه الأعلى.');
              const key=JSON.stringify(current);
              hits=key===dataKey?hits+1:1;
              dataKey=key;
              if (hits>=3) { got=current; break; }
            }
          }
          await sleep(fresh || clearlyEmpty ? 240 : 100);
        }
      } finally {
        observer.disconnect();
      }
      checkContext(opt);
      if(got||noData) {
        if(attempt) diagnostic('ROWS_RETRY_OK',completed+1,opts.length);
        break;
      }
      // A scoped previous request is still in flight: do not overlap a retry
      // or proceed to a different evaluation that could consume its response.
      if(rowRequest?.busy()) break;
      }
      } finally { rowRequest?.disconnect(); }
      if(noData) {
        diagnostic('ROWS_EMPTY',completed+1,opts.length);
        empty.push(opt.label);
        onProgress(++completed,opts.length);
        continue;
      }
      if (!got) diagnostic('BLOCKED_ROWS',completed+1,opts.length);
      if (!got) {
        const error=new Error('تعذّر تأكيد تحميل جدول التقييم الجديد: '+opt.label+(lastError?'؛ '+lastError:''));
        if(wholeExport)error.code='EXPORT_ROWS_UNAVAILABLE';
        throw error;
      }
      const one=got.books[0];
      const nowMeta=JSON.stringify([got.teacherName,got.schoolName,got.academicYear,one.school,one.grade,one.section,one.subject]);
      if (meta!==null && nowMeta!==meta) throw new Error('توقف السحب: بيانات المعلم أو المدرسة أو المادة تغيّرت.');
      const rows=new Map();
      for (const st of one.students) {
        if (!/^\d+$/.test(st.studentId)||!st.name||rows.has(st.studentId)||!Object.hasOwn(st.marks||{},opt.label))
          throw new Error('توقف السحب: سجل طالب غير صالح أو مكرر.');
        rows.set(st.studentId,st);
      }
      if (roster===null) {
        meta=nowMeta;
        roster=new Map([...rows].map(([id,st])=>[id,{...st,marks:Object.create(null)}]));
        book={...one,assessments:[],assessmentMaxMarks:Object.create(null),assessmentStatus:Object.create(null),students:[...roster.values()]};
      }
      if (roster.size!==rows.size || [...rows].some(([id,st])=>roster.get(id)?.name!==st.name))
        throw new Error('توقف السحب: قائمة الطلاب ليست مطابقة بين التقييمات.');
      diagnostic('ROWS_CONFIRMED',completed+1,opts.length);
      book.assessments.push(opt.label);
      book.assessmentStatus[opt.label]='DATA';
      book.assessmentMaxMarks[opt.label]=one.assessmentMaxMarks[opt.label];
      for (const [id,st] of rows) roster.get(id).marks[opt.label]=st.marks[opt.label];
      onProgress(++completed, opts.length);
    }
    if(!book)return {books:[],noData:true};
    for(const label of empty)book.assessmentStatus[label]='NO_DATA';
    const [teacherName,schoolName,academicYear] = JSON.parse(meta);
    return {teacherName,schoolName,academicYear,books:[book]};
  }
  const listKey = el => JSON.stringify(options(el||{options:[]}));
  const pathOk = () => location.origin==='https://emis.unrwa.org' &&
        /^\/student\/assessment\/filltaughtstudentmarks\/?$/i.test(location.pathname);
  function checkList(el, id) {
    const opts=options(el);
    if(new Set(opts.map(o=>o.value)).size!==opts.length ||
       new Set(opts.map(o=>o.label)).size!==opts.length)
      throw Error('توجد خيارات مكررة في قائمة '+id+'؛ توقّف السحب قبل خلط البيانات.');
    return opts;
  }
  async function waitList(id, verify, old=null, diagnostic=()=>{}, ordinal=0, total=0) {
    diagnostic('WAIT_'+listPhases[id],ordinal,total);
    let candidate=null,key='',stableAt=0;
    const started=Date.now(),till=started+20000;
    while(Date.now()<=till){
      verify();
      const el=node(id), now=Date.now();
      if(el?.tagName==='SELECT'&&!el.disabled&&options(el).length){
        const sig=listKey(el);
        if(candidate!==el||key!==sig){candidate=el;key=sig;stableAt=now;}
        const fresh=!old || el!==old.el || sig!==old.sig || old.refreshed || old.request.confirms();
        // EMIS can keep an identical assessment list when switching subjects.
        // Reuse only the exact list already proven for a prior sibling in this
        // section, after the new subject selection is anchored and settles.
        // This only provides candidates: collect() still freshly loads every table.
        const reuse=id==='Assessments'&&!fresh&&old?.verifiedSibling?.el===el &&
          old.verifiedSibling.sig===sig && now-started>=2000 && now-stableAt>=750;
        if((fresh||reuse)&&!old?.request.busy()&&now-stableAt>=350){
          const ready=checkList(el,id);
          if(reuse) diagnostic('ASSESSMENTS_REUSED',ordinal,total);
          diagnostic('LIST_'+listPhases[id],ready.length,ready.length);
          return {ready,el,sig,reused:!!reuse};
        }
      }else{candidate=null;key='';stableAt=now;}
      await sleep(125);
    }
    diagnostic('BLOCKED_'+listPhases[id],ordinal,total);
    const names={Grades:'الصفوف',Section:'الشُعب',Subject:'المواد',Assessments:'التقييمات'};
    throw Error('تعذّر تأكيد تحميل قائمة '+(names[id]||id)+' الجديدة من EMIS.');
  }
  async function collectAll(assessmentColumn,isCancelled=()=>false,onProgress=()=>{},diagnostic=()=>{},checkpoint=null){
    const resumeRecords=Array.isArray(checkpoint?.records)?checkpoint.records.slice(0,120):[];
    if(!pathOk())throw Error('افتح صفحة إدخال العلامات في EMIS أولًا.');
    const checkRoute=()=>{
      if(isCancelled()||!pathOk())throw Error('توقّف سحب دفتر العلامات.');
    };
    let percent=0, sectionsDone=0, assessmentsDone=0;
    const books=[];
    const publish=(fraction,done=0,total=0,title='')=>{
      percent=Math.max(percent,Math.min(96,Math.floor(fraction*96)));
      onProgress(done,total,books.length,title,{percent,sections:sectionsDone,assessments:assessmentsDone});
    };
    publish(0);
    const {ready:grades}=await waitList('Grades',checkRoute,null,diagnostic);
    const school=node('School')?.value||'';
    const report=node('ReportType')?.value||'';
    const yearText=()=>clean([...document.querySelectorAll('a[href="/"]')].find(a=>{
      const normalized=clean(a.textContent).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
      return /^\d{4}\s*[-–—/]\s*\d{4}$/.test(normalized);
    })?.textContent);
    const schoolTitle=()=>clean(selected(node('School'))?.textContent)||clean(document.querySelector('.profile-data .profile-data-title')?.textContent);
    const teacher=()=>clean(document.querySelector('.profile-data-name')?.textContent);
    const year=yearText(),schoolName=schoolTitle(),teacherName=teacher();
    const scope=year&&schoolName&&teacherName?JSON.stringify([school,schoolName,year,teacherName,report]):'';
    const candidates=new Map(resumeRecords.filter(r=>r?.version===1&&scope&&r.scope===scope&&typeof r.key==='string')
      .map(r=>[r.key,r]));
    const gradeOptions=listKey(node('Grades'));
    const anchors=new Map();
    const check=()=>{
      checkRoute();
      if(listKey(node('Grades'))!==gradeOptions)throw Error('تغيّرت قائمة الصفوف أثناء السحب.');
      if((node('School')?.value||'')!==school||(node('ReportType')?.value||'')!==report)
        throw Error('تغيّرت المدرسة أو نوع التقرير أثناء السحب.');
      for(const [id,opt] of anchors){
        const el=node(id);
        if(!el||el.value!==opt.value||clean(selected(el)?.textContent)!==opt.label)
          throw Error('تغيّر اختيار '+opt.label+' أثناء سحب الدفتر.');
      }
    };
    async function advance(id,opt,child,ordinal,total,verifiedSibling=null){
      check();
      if(hasUnsavedMarks(table()))throw Error('هناك علامات غير محفوظة. احفظها في EMIS قبل متابعة سحب الدفتر.');
      const el=node(id), next=node(child);
      if(!el||!options(el).some(o=>o.value===opt.value&&o.label===opt.label))
        throw Error('اختفى الخيار '+opt.label+' من EMIS أثناء السحب.');
      const request=scopedListRequest(()=>listKey(node(child)),id,opt.value,child);
      const prior={el:next,sig:listKey(next),refreshed:false,request,verifiedSibling};
      const observe=new MutationObserver(records=>{
        if(!next)return;
        if(records.some(r=>
          r.type==='childList' && (r.target===next||next.contains(r.target)) &&
          [...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1 && n.matches('option,optgroup')) ||
          r.type==='characterData' && next.contains(r.target) && r.target.parentElement?.closest('option') &&
          r.oldValue!==r.target.data))prior.refreshed=true;
      });
      // Watch rebuilding of even an identical list. Selector values alone are not proof.
      observe.observe(document.documentElement,{subtree:true,childList:true,characterData:true,characterDataOldValue:true});
      anchors.set(id,opt);
      try{
        diagnostic('CHOOSE_'+({Grades:'GRADE',Section:'SECTION',Subject:'SUBJECT'}[id]),ordinal,total);
        request.choose(()=>choose(el,opt.value));
        return await waitList(child,check,prior,diagnostic,ordinal,total);
      }finally{observe.disconnect();request.stop();}
    }
    let meta=null, emptyBooks=0;
    for(const [gi,grade] of grades.entries()){
      const {ready:sections}=await advance('Grades',grade,'Section',gi+1,grades.length);
      for(const [si,section] of sections.entries()){
        const {ready:subjects}=await advance('Section',section,'Subject',si+1,sections.length);
        let verifiedSibling=null;
        for(const [ui,subject] of subjects.entries()){
          const title=[grade.label,section.label,subject.label].join(' / ');
          const fraction=part=>(gi+(si+(ui+part)/subjects.length)/sections.length)/grades.length;
          try{
            const list=await advance('Subject',subject,'Assessments',ui+1,subjects.length,verifiedSibling);
            // Reuse a fully verified subject only for this account-bound scope and exact current options.
            const key=JSON.stringify([[grade.value,grade.label],[section.value,section.label],[subject.value,subject.label],list.sig]);
            const saved=candidates.get(key);
            const totalOptions=list.ready.filter(o=>!excluded.test(o.label)).length;
            const canResume=!!saved&&scope&&yearText()===year&&schoolTitle()===schoolName&&teacher()===teacherName &&
              JSON.stringify(saved.identity)===JSON.stringify([teacherName,schoolName,year]) &&
              saved.book?.grade===grade.label&&saved.book.section===section.label&&saved.book.subject===subject.label &&
              Array.isArray(saved.book.students)&&saved.book.students.length>0 &&
              saved.book.assessments?.every(label=>list.ready.some(o=>o.label===label)&&Number.isFinite(saved.book.assessmentMaxMarks?.[label]));
            let subjectDone=0,result;
            if(canResume){
              assessmentsDone+=totalOptions;
              publish(fraction(1),totalOptions,totalOptions,title);
              diagnostic('BOOK_RESTORED',books.length+1);
              result={teacherName,schoolName,academicYear:year,books:[saved.book]};
            } else {
              result=await collect(assessmentColumn,()=>{check();return false;},
                (done,total)=>{
                  assessmentsDone+=Math.max(0,done-subjectDone);
                  subjectDone=done;
                  publish(fraction(total?done/total:0),done,total,title);
                },true,diagnostic,null,true);
            }
            if(!list.reused)verifiedSibling={el:list.el,sig:list.sig};
            if(result.noData){emptyBooks++;anchors.delete('Subject');continue;}
            const book=result.books[0];
            if(book.grade!==grade.label||book.section!==section.label||book.subject!==subject.label)
              throw Error('لم يتطابق الجدول مع الصف والشعبة والمادة المختارة.');
            const identity=[result.teacherName,result.schoolName,result.academicYear];
            if(meta&&JSON.stringify(identity)!==JSON.stringify(meta))throw Error('تغير حساب EMIS أو المدرسة أثناء السحب.');
            meta=identity; books.push(book);
            diagnostic('BOOK_CONFIRMED',books.length);
            if(!canResume&&scope&&typeof checkpoint?.save==='function'&&yearText()===year&&schoolTitle()===schoolName&&teacher()===teacherName &&
              JSON.stringify(identity)===JSON.stringify([teacherName,schoolName,year])){
              const saved=await checkpoint.save({version:1,scope,key,identity,book});
              diagnostic(saved?'CHECKPOINT_SAVED':'CHECKPOINT_SKIPPED',books.length);
            }
            if(books.length>120)throw Error('الدفتر أكبر من سعة النسخة التجريبية (120 ورقة علامات).');
            anchors.delete('Subject');
          }catch(e){
            const failure=Error(title+': '+String(e.message||e));
            if(e?.code==='EXPORT_ROWS_UNAVAILABLE')failure.code=e.code;
            throw failure;
          }
        }
        anchors.delete('Section');
        sectionsDone++;
        publish((gi+(si+1)/sections.length)/grades.length);
      }
      anchors.delete('Grades');
      publish((gi+1)/grades.length);
    }
    check();
    if(!books.length)throw Error('لم يعرض EMIS بيانات علامات قابلة للتصدير.');
    const [teacherNameFinal,schoolNameFinal,academicYear]=meta;
    diagnostic('DONE',books.length);
    return {teacherName:teacherNameFinal,schoolName:schoolNameFinal,academicYear,books,emptyBooks};
  }
  let previousImportSubject=null;
  async function openVerified(book,assessment,assessmentColumn,isCancelled=()=>false,diagnostic=()=>{}){
    if(!pathOk())throw Error('افتح صفحة إدخال العلامات في EMIS أولًا.');
    const school=node('School')?.value||'',report=node('ReportType')?.value||'';
    const anchors=new Map();
    const subjectKey=()=>JSON.stringify(['Grades','Section','Subject'].map(id=>{
      const el=node(id);return [el?.value||'',clean(selected(el)?.textContent)];
    }));
    const beforeSubject=previousImportSubject;
    // Reuse evidence only when the selected source subject is still exactly the one
    // whose table was proved fresh by the previous import operation.
    previousImportSubject=null;
    const check=()=>{
      if(isCancelled()||!pathOk()||school!==(node('School')?.value||'')||report!==(node('ReportType')?.value||''))
        throw Error('تغيّر الموقع أو المدرسة أو نوع التقرير أثناء الانتقال.');
      for(const [id,opt] of anchors){
        const el=node(id);
        if(!el||el.value!==opt.value||clean(selected(el)?.textContent)!==opt.label)
          throw Error('تغيّر اختيار '+opt.label+' أثناء الانتقال.');
      }
    };
    const targets=[['Grades',book.grade,'Section'],['Section',book.section,'Subject'],['Subject',book.subject,'Assessments']];
    let list=(await waitList('Grades',check,null,diagnostic)).ready;
    let priorLevelsSame=true;
    for(const [id,label,child] of targets){
      check();
      const el=node(id), matches=list.filter(o=>o.label===clean(label));
      if(matches.length!==1)throw Error('تعذّر مطابقة خيار «'+label+'» في EMIS.');
      const opt=matches[0], next=node(child);
      anchors.set(id,opt);
      if(el.value===opt.value&&priorLevelsSame){
        list=(await waitList(child,check,null,diagnostic)).ready;
        continue;
      }
      if(hasUnsavedMarks(table()))throw Error('توجد علامات غير محفوظة؛ راجعها في EMIS قبل الانتقال.');
      const sig=listKey(next), request=scopedListRequest(()=>listKey(node(child)),id,opt.value,child);
      const old={el:next,sig,refreshed:false,request,verifiedSibling:id==='Subject'&&priorLevelsSame&&beforeSubject?.school===school&&beforeSubject?.report===report&&beforeSubject?.key===subjectKey()&&beforeSubject.el===next&&beforeSubject.sig===sig?beforeSubject:null};
      const observe=new MutationObserver(records=>{
        if(next&&records.some(r=>
          (r.type==='childList'&&(r.target===next||next.contains(r.target))&&[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&n.matches('option,optgroup'))) ||
          (r.type==='characterData'&&next.contains(r.target)&&r.target.parentElement?.closest('option')&&r.oldValue!==r.target.data)))old.refreshed=true;
      });
      observe.observe(document.documentElement,{subtree:true,childList:true,characterData:true,characterDataOldValue:true});
      try{
        diagnostic('CHOOSE_'+({Grades:'GRADE',Section:'SECTION',Subject:'SUBJECT'}[id]),1,1);
        request.choose(()=>choose(el,opt.value));
        list=(await waitList(child,check,old,diagnostic)).ready;
      }finally{observe.disconnect();request.stop();}
      priorLevelsSame=false;
    }
    if(assessment&&typeof assessment==='object'){
      const candidate=list.filter(o=>!excluded.test(o.label)&&assessmentColumn(o.label)===assessment.column);
      if(candidate.length!==1)throw Error('التقييم المطلوب غير موجود في قائمة EMIS أو غير محدد بدقة.');
      assessment=candidate[0].label;
    }
    const result=await collect(assessmentColumn,()=>{check();return false;},()=>{},true,diagnostic,assessment);
    check();
    if(result.noData||result.books?.[0]?.assessments?.[0]!==assessment)
      throw Error('لم يُعرض التقييم المطلوب بعد إعادة القراءة من EMIS.');
    const a=node('Assessments');
    previousImportSubject={school,report,key:subjectKey(),el:a,sig:listKey(a)};
    return {...result,proof:{table:table()}};
  }
  globalThis.SmartEmisBatch={collect,collectAll,openVerified};
})();
