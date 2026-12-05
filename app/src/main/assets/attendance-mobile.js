(() => {
  'use strict';
  if (location.origin !== 'https://emis.unrwa.org') return;
  if (window.__SMART_EMIS_MAIN_BRIDGE__) {
    document.documentElement.dataset.smartEmisBridgeReady = '1';
    return;
  }
  window.__SMART_EMIS_MAIN_BRIDGE__ = true;
  document.documentElement.dataset.smartEmisBridgeReady = '1';

  // EMIS renders attendance through JSONP, not /Student/Attendance XHR.
  // Only the page's own SectionStudentAttendanceGradeLeader response can
  // establish that a particular day has been loaded. No student data leaves
  // this origin; this acknowledgement contains only date/count/status.
  function bindAttendanceResponse(){
    if(typeof window.jQuery!=='function')return false;
    if(window.__smartEmisAttendanceResponseBound)return true;
    window.__smartEmisAttendanceResponseBound=true;
    window.jQuery(document).ajaxSuccess((_event,_xhr,settings,json)=>{
      try{
        if(!/\/lookup\/SectionStudentAttendanceGradeLeader(?:[?\/]|$)/i.test(String(settings?.url||'')))return;
        const url=new URL(settings.url,location.href);
        const req=new URLSearchParams(url.search);
        if(typeof settings.data==='string'){
          for(const [k,v] of new URLSearchParams(settings.data))req.set(k,v);
        }else if(settings.data&&typeof settings.data==='object'){
          for(const [k,v] of Object.entries(settings.data))req.set(k,String(v));
        }
        const data=typeof json==='object'&&json?json:{};
        // This is a read-only projection of the EMIS reply. Never infer
        // presence from an unselected checkbox or a recycled DataTable.
        const students=Array.isArray(data.Data)?data.Data.map((r,i)=>{
          const hasRecord=r.HasRecord===true||r.HasRecord===1||String(r.HasRecord).toLowerCase()==='true';
          const reason=Number(r.ReasonId);
          return {studentId:String(r.ID??''),name:String(r.Name??'').trim(),
            section:String(r.Section??'').trim(),no:String(i+1),
            code:!hasRecord?0:reason===2?1:reason===3?2:null};
        }):null;
        document.dispatchEvent(new CustomEvent('SMART_EMIS_ATTENDANCE_RESPONSE',{detail:{
          requestDate:req.get('date')||'',requestDateTo:req.get('dateTo')||'',
          count:students?students.length:null,students,
          message:data.Message==null?null:Number(data.Message),
          receivedAt:Date.now()
        }}));
      }catch(_ignored){}
    });
    return true;
  }
  // The MAIN bridge is injected at document_start, before EMIS loads jQuery.
  if(!bindAttendanceResponse()){
    let attempts=0;
    const t=setInterval(()=>{attempts++;if(bindAttendanceResponse()||attempts>200)clearInterval(t);},100);
  }

  document.addEventListener('SMART_EMIS_PAGE_COMMAND', (event) => {
    const d = event.detail || {};

    // Select changes must run in EMIS' MAIN world so its jQuery/bootstrap-select
    // cascade receives the exact same events as a teacher using the page.
    if (d.type === 'select' && typeof d.selector === 'string') {
      if (!['#School','#Grades','#Section','#Subject','#Assessments','#ReportType'].includes(d.selector)) return;
      const el = document.querySelector(d.selector);
      if (!el || el.tagName !== 'SELECT') return;
      try {
        if (window.jQuery) {
          const $el = window.jQuery(el);
          $el.val(String(d.value));
          try { if (typeof $el.selectpicker === 'function') $el.selectpicker('refresh'); } catch (_) {}
          $el.trigger('input');
          $el.trigger('change');
          try { if (typeof $el.selectpicker === 'function') $el.selectpicker('refresh'); } catch (_) {}
        } else {
          el.value = String(d.value);
          el.dispatchEvent(new Event('input', {bubbles:true}));
          el.dispatchEvent(new Event('change', {bubbles:true}));
        }
        document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{detail:{ok:true,type:'select',selector:d.selector,value:el.value}}));
      } catch (error) {
        document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{detail:{ok:false,type:'select',selector:d.selector,error:String(error?.message||error)}}));
      }
      return;
    }



    if(d.type==='attendance-date-set'){
      const respond=(detail)=>document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{
        detail:{type:'attendance-date-set',...detail}
      }));
      try{
        if(!/^\d{4}-\d{2}-\d{2}$/.test(String(d.iso||'')))throw new Error('Invalid attendance date');
        const [y,m,day]=d.iso.split('-').map(Number);
        const intended=new Date(y,m-1,day);
        if(intended.getFullYear()!==y||intended.getMonth()!==m-1||intended.getDate()!==day)throw new Error('Invalid calendar day');
        const input=document.querySelector('#LeaveFrom');
        const to=document.querySelector('#LeaveTo');
        if(!input||!to)throw new Error('EMIS LeaveFrom/LeaveTo not found');
        if(typeof window.jQuery!=='function'||typeof window.jQuery.fn.datepicker!=='function')throw new Error('EMIS datepicker not loaded');
        if(!bindAttendanceResponse())throw new Error('Cannot monitor attendance API response');
        const $input=window.jQuery(input);
        const formatted=`${String(day).padStart(2,'0')}/${String(m).padStart(2,'0')}/${y}`;
        // The source's changeDate handler submits BOTH dates to JSONP.
        // Restrict dateTo to this day before triggering that handler.
        to.value=formatted;
        const current=$input.datepicker('getDate');
        const same=current instanceof Date&&!isNaN(current)&&current.getFullYear()===y&&current.getMonth()===m-1&&current.getDate()===day;
        $input.datepicker('setDate',intended);
        // bootstrap-datepicker does not always emit changeDate if unchanged.
        if(same)$input.trigger('changeDate');
        respond({ok:true,iso:d.iso,actual:input.value,dateTo:to.value,trigger:'datepicker/changeDate'});
      }catch(error){respond({ok:false,error:String(error?.message||error)})}
      return;
    }

    if (d.type === 'input-set') {
      const el = document.querySelector('[data-smart-emis-input-target="1"]');
      if (!el) {
        document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{detail:{ok:false,type:'input-set',error:'input target not found'}}));
        return;
      }
      try {
        const value=String(d.value??'');
        if (window.jQuery) {
          const $el=window.jQuery(el);
          $el.val(value);
          $el.trigger('input');
          $el.trigger('change');
          $el.trigger('blur');
        } else {
          const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
          const setter=Object.getOwnPropertyDescriptor(proto,'value')?.set;
          if(setter)setter.call(el,value);else el.value=value;
          el.dispatchEvent(new Event('input',{bubbles:true}));
          el.dispatchEvent(new Event('change',{bubbles:true}));
          el.dispatchEvent(new Event('blur',{bubbles:true}));
        }
        document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{detail:{ok:true,type:'input-set',value:el.value}}));
      } catch (error) {
        document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{detail:{ok:false,type:'input-set',error:String(error?.message||error)}}));
      }
      return;
    }

    // v1.1.3: save through the page world too. Some EMIS builds bind the save
    // action through page-owned jQuery handlers; triggering it here is more reliable
    // than a content-script-only click. The content script marks exactly one safe
    // candidate with this temporary data attribute.
    if (d.type === 'attendance-row-set') {
      const row=document.querySelector('[data-smart-emis-attendance-row-target="1"]');
      if(!row){document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{detail:{ok:false,type:'attendance-row-set',error:'attendance row target not found'}}));return;}
      try{
        const code=Number(d.code);const selects=[...row.querySelectorAll('select')].filter(x=>!x.disabled);let statusSelect=null,targetOption=null;
        for(const sel of selects){for(const opt of [...sel.options]){const t=String(opt.textContent||'').replace(/\s+/g,' ').trim();const match=code===0?/حاضر|present/i.test(t):code===1?(/مبرر|معذور|excused/i.test(t)&&!/غير\s*مبرر|unexcused/i.test(t)):/غير\s*مبرر|غير\s*معذور|unexcused/i.test(t);if(match){statusSelect=sel;targetOption=opt;break}}if(statusSelect)break}
        if(!statusSelect||!targetOption)throw new Error('status select/option not found');
        const check=[...row.querySelectorAll('input[type="checkbox"]')].find(x=>!x.disabled&&!x.hidden);
        const setSelect=()=>{if(window.jQuery){const $s=window.jQuery(statusSelect);$s.val(String(targetOption.value));$s.trigger('input');$s.trigger('change');}else{statusSelect.value=String(targetOption.value);statusSelect.dispatchEvent(new Event('input',{bubbles:true}));statusSelect.dispatchEvent(new Event('change',{bubbles:true}));}};
        // Use a real click for the row checkbox. EMIS may listen to `click`
        // (not only `change`) to mark this student for an attendance update.
        const setCheck=(checked)=>{
          if(!check||check.checked===checked)return;
          check.click();
          if(check.checked!==checked)throw new Error('تعذر تأكيد تحديد الطالب من مربع الاختيار');
        };
        // Select the requested status before marking the row as changed.
        // On some EMIS builds, the row checkbox is the commit trigger; marking
        // it first submits the *old* ("present") state to the server.
        const lockedCheck=[...row.querySelectorAll('input[type="checkbox"]')].find(x=>x.disabled&&x.name==='ArrayID');
        if(lockedCheck)throw new Error('سجل غياب الطالب مُعتمد أو مغلق ولا يسمح EMIS بتعديله.');
        setSelect();
        if(check && !check.checked){
          setCheck(true);
          // EMIS's .check-item change handler always forces code 3 when
          // checked. Reapply the *chosen* code after checking the row.
          setSelect();
        }
        // If this row had already been selected, the status change event above
        // is the only save notification. Do not click a checked box off.
        if(String(statusSelect.value)!==String(targetOption.value))throw new Error('لم يتم تثبيت حالة الدوام المطلوبة');
        document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{detail:{ok:true,type:'attendance-row-set',code,value:statusSelect.value,checked:check?check.checked:null,persisted:false}}));
      }catch(error){document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{detail:{ok:false,type:'attendance-row-set',error:String(error?.message||error)}}));}
      return;
    }

    // Attendance is NOT saved by changing .ArrayReason alone. EMIS requires a
    // native submission of #xForm. Its #btn calls UpdateValues() and submits
    // /Student/Attendance/AddTeacher with checked ArrayID and reasons (#ss).
    if (d.type === 'attendance-submit') {
      const respond = detail => document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT', {
        detail: {type:'attendance-submit', ...detail}
      }));
      try {
        const form=document.querySelector('form#xForm');
        const button=form?.querySelector('button#btn');
        if(!form||!button||!form.contains(button)||button.disabled)throw new Error('زر التأكيد أو نموذج الغياب غير متاح');
        const action=new URL(form.getAttribute('action')||'',location.href);
        if(action.origin!=='https://emis.unrwa.org'||action.pathname!=='/Student/Attendance/AddTeacher')throw new Error('مسار حفظ الغياب لا يطابق EMIS المعتمد');
        const raw=String(document.querySelector('#LeaveFrom')?.value||'');
        const date=raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        const actual=date?`${date[3]}-${date[2].padStart(2,'0')}-${date[1].padStart(2,'0')}`:'';
        if(!actual||actual!==String(d.date||''))throw new Error(`تاريخ الحفظ مختلف: ${actual||'غير معروف'} بدل ${d.date||''}`);
        // The live page has one visible date (#LeaveFrom) but also submits a
        // hidden #LeaveTo that can still contain today's date. Do not risk a
        // multi-day range when the workbook intends to update ONE day only.
        const leaveTo=form.querySelector('#LeaveTo');
        if(!leaveTo)throw new Error('حقل نهاية نطاق الغياب #LeaveTo غير موجود؛ رفض الحفظ للحماية');
        if(leaveTo.value!==raw)leaveTo.value=raw;
        if(leaveTo.value!==raw)throw new Error('تعذر تقييد نطاق الغياب إلى يوم واحد');
        if(typeof window.UpdateValues!=='function')throw new Error('دالة UpdateValues غير موجودة في صفحة الغياب');
        window.UpdateValues();
        const selected=[...form.querySelectorAll('#searchable1 input.check-item:checked')].filter(x=>!x.disabled);
        const values=String(form.querySelector('#ss')?.value||'').split(',').filter(Boolean);
        if(!selected.length||values.length!==selected.length)throw new Error(`عدم تطابق الصفوف المحددة (${selected.length}) مع الحالات (${values.length})`);
        if(values.some(v=>!['1','2','3'].includes(v)))throw new Error('حالة غياب غير معتمدة داخل النموذج');
        if(Number(d.changed||0)>selected.length)throw new Error('عدد التعديلات أكبر من الصفوف المحددة؛ تم منع الحفظ');
        // Default form submission is essential: calling UpdateValues alone
        // never persists changes. Do not bypass validation or submit via fetch.
        button.click();
        respond({ok:true,selectedCount:selected.length,reasonCount:values.length,clicked:true,persisted:false,dayOnly:true});
      }catch(error){respond({ok:false,error:String(error?.message||error)})}
      return;
    }

    if (d.type === 'save-click') {
      const el = document.querySelector('[data-smart-emis-save-target="1"]');
      if (!el) {
        document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{detail:{ok:false,type:'save-click',error:'save target not found'}}));
        return;
      }
      try {
        if (window.jQuery) window.jQuery(el).trigger('click');
        else el.click();
        document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{detail:{ok:true,type:'save-click'}}));
      } catch (error) {
        document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{detail:{ok:false,type:'save-click',error:String(error?.message||error)}}));
      }
    }

    if (d.type === 'save-confirm') {
      const el = document.querySelector('[data-smart-emis-save-confirm-target="1"]');
      if (!el) {
        document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{detail:{ok:false,type:'save-confirm',error:'save confirm target not found'}}));
        return;
      }
      try {
        if (window.jQuery) window.jQuery(el).trigger('click');
        else el.click();
        document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{detail:{ok:true,type:'save-confirm'}}));
      } catch (error) {
        document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_RESULT',{detail:{ok:false,type:'save-confirm',error:String(error?.message||error)}}));
      }
    }
  });

  document.documentElement.dataset.smartEmisBridgeReady = '1';
  document.dispatchEvent(new CustomEvent('SMART_EMIS_BRIDGE_READY'));
})();

;(()=>{
const $=s=>document.querySelector(s), check=(x,m)=>{if(!x)throw Error(m||'تعذّر تأكيد بيانات الغياب')}, wait=n=>new Promise(r=>setTimeout(r,n))
const ctx=()=>JSON.stringify([...document.querySelectorAll('select:not(.ArrayReason)')].filter(x=>!x.closest('table')&&!/length/.test(x.name)).map(x=>[x.id||x.name,x.value,x.selectedOptions[0]?.textContent.trim()]))
const iso=s=>String(s).split(' ')[0].replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,(_,d,m,y)=>y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0'))
const cmd=d=>document.dispatchEvent(new CustomEvent('SMART_EMIS_PAGE_COMMAND',{detail:d}))
const state=window.attMobile={status:'busy',msg:'قراءة الغياب'}
const fail=e=>Object.assign(state,{status:'error',msg:e.message||String(e)})
async function load(date,c){
 check(ctx()===c,'تغيّر الصف أو الشعبة')
 let result,ack
 const receive=e=>{if(iso(e.detail.requestDate)===date&&iso(e.detail.requestDateTo)===date)result=e.detail}
 const done=e=>{if(e.detail.type==='attendance-date-set')ack=e.detail}
 document.addEventListener('SMART_EMIS_ATTENDANCE_RESPONSE',receive)
 document.addEventListener('SMART_EMIS_PAGE_RESULT',done)
 try{
 cmd({type:'attendance-date-set',iso:date});check(ack?.ok,ack?.error)
 for(let i=0;i<270&&!result;i++)await wait(100)
 await wait(450)
 check(result&&ctx()===c&&iso($('#LeaveFrom').value)===date&&iso($('#LeaveTo').value)===date,'تعذر تأكيد تاريخ '+date)
 if([2,3,4].includes(result.message))return []
 const rows=result.students
 check(Array.isArray(rows)&&new Set(rows.map(x=>x.studentId)).size===rows.length&&rows.every(x=>/^\d+$/.test(x.studentId)&&x.name&&[0,1,2].includes(x.code)),'استجابة غير مكتملة '+date)
 return rows.map(x=>[date,x.studentId,x.name,x.section,String(x.code),String(x.code),c,result.message===1?'مغلق':'متاح'])
 }finally{document.removeEventListener('SMART_EMIS_ATTENDANCE_RESPONSE',receive);document.removeEventListener('SMART_EMIS_PAGE_RESULT',done)}
}
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const head=['التاريخ','Student_ID','اسم الطالب','الشعبة','الأصل','الحالة الجديدة','السياق','السجل']
async function book(rows){
 const z=new JSZip(),ns='http://schemas.openxmlformats.org/',rel=ns+'officeDocument/2006/relationships',ss=ns+'spreadsheetml/2006/main'
 const link=(kind,path)=>'<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+kind+'" Target="'+path+'"/></Relationships>'
 z.file('_rels/.rels',link('officeDocument','xl/workbook.xml'))
 z.file('xl/_rels/workbook.xml.rels',link('worksheet','worksheets/sheet1.xml'))
 z.file('[Content_Types].xml','<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>')
 z.file('xl/workbook.xml','<workbook xmlns="'+ss+'" xmlns:r="'+rel+'"><sheets><sheet name="الغياب" sheetId="1" r:id="rId1"/></sheets></workbook>')
 z.file('xl/worksheets/sheet1.xml','<worksheet xmlns="'+ss+'"><sheetViews><sheetView workbookViewId="0" rightToLeft="1"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="2" width="17" customWidth="1"/><col min="3" max="3" width="38" customWidth="1"/><col min="4" max="6" width="18" customWidth="1"/><col min="7" max="7" hidden="1" width="1"/></cols><sheetData>'+[head,...rows].map((r,i)=>'<row r="'+(i+1)+'">'+r.map((v,j)=>'<c r="'+String.fromCharCode(65+j)+(i+1)+'" t="inlineStr"><is><t>'+esc(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData><autoFilter ref="A1:H'+(rows.length+1)+'"/><dataValidations count="1"><dataValidation type="list" showErrorMessage="1" sqref="F2:F'+(rows.length+1)+'"><formula1>"0,1,2"</formula1></dataValidation></dataValidations></worksheet>')
 return z.generateAsync({type:'base64',compression:'DEFLATE'})
}
async function parse(b){
 const z=await JSZip.loadAsync(b,{base64:true}), xml=async p=>new DOMParser().parseFromString(await z.file('xl/'+p).async('string'),'application/xml')
 const strings=z.file('xl/sharedStrings.xml')?[...(await xml('sharedStrings.xml')).querySelectorAll('si')].map(s=>s.textContent):[]
 const doc=await xml('worksheets/sheet1.xml');check(!doc.querySelector('parsererror,f'),'الملف يحتوي صيغًا أو بيانات غير صالحة')
 const rows=[...doc.querySelectorAll('sheetData row')].map(row=>{let a=Array(8).fill('');for(const cell of row.querySelectorAll('c')){const j=cell.getAttribute('r').charCodeAt(0)-65;a[j]=cell.getAttribute('t')==='s'?strings[Number(cell.textContent)]:cell.textContent}return a})
 check(JSON.stringify(rows.shift())===JSON.stringify(head),'اختر دفتر الغياب الصادر من هذا التطبيق')
 return rows
}
function stage(changes,live,c){
 const date=changes[0][0],form=$('form#xForm')
 check(form&&ctx()===c&&iso($('#LeaveFrom').value)===date&&iso($('#LeaveTo').value)===date)
 const controls=[...form.querySelectorAll('#searchable1 input.check-item')]
 const map=new Map()
 for(const box of controls){
 const tr=box.closest('tr'),id=tr.querySelector('a[href*="/Student/Home/StudentProfile/"]')?.pathname.match(/\/(\d+)\/?$/)?.[1],sel=tr.querySelector('select.ArrayReason'),r=live.find(x=>x[1]===id)
 check(r&&!map.has(id)&&sel&&String(+r[4]+1)===sel.value,'الجدول لا يطابق السجل الحالي')
 map.set(id,{box,sel})
 }
 check(map.size===live.length&&changes.every(r=>{let p=map.get(r[1]);return p&&!p.box.disabled&&!p.sel.disabled}),'سجل مغلق أو جدول غير مكتمل')
 for(const r of changes){const {box,sel}=map.get(r[1]);if(!box.checked)box.click();sel.value=String(+r[5]+1);sel.dispatchEvent(new Event('change',{bubbles:true}));check(box.checked&&sel.value===String(+r[5]+1))}
 window.UpdateValues()
 const chosen=controls.filter(b=>b.checked&&!b.disabled),values=form.querySelector('#ss').value.split(',').filter(Boolean)
 check(chosen.length===values.length&&chosen.every((b,i)=>b.closest('tr').querySelector('select.ArrayReason').value===values[i]))
 for(const r of live){const p=map.get(r[1]),target=changes.find(x=>x[1]===r[1])?.[5]??r[4];check(p.sel.value===String(+target+1)&&(!changes.some(x=>x[1]===r[1])||chosen.includes(p.box)))}
 check(ctx()===c)
 cmd({type:'attendance-submit',date,changed:changes.length})
}
state.start=async (mode,a,b)=>{
 try{
 check(location.origin==='https://emis.unrwa.org'&&$('#LeaveFrom')&&$('#LeaveTo'),'افتح صفحة الغياب وحدد الصف والشعبة أولًا')
 const c=ctx();check(c!=='[]','اختر الصف والشعبة')
 if(mode==='pull'){
 const dates=[];for(let d=new Date(a+'T12:00Z');d<=new Date(b+'T12:00Z');d.setUTCDate(d.getUTCDate()+1)){check(dates.length<180);if(d.getUTCDay()<5)dates.push(d.toISOString().slice(0,10))}
 check(dates.length,'تحقق من الفترة');let rows=[],days=0
 for(const date of dates){state.msg=date+' · '+(dates.indexOf(date)+1)+' / '+dates.length;const part=await load(date,c);if(part.length)days++;rows.push(...part)}
 check(rows.length,'لا توجد بيانات');check(days<8||rows.some(x=>x[4]!=='0'),'لم يُرصد غياب خلال ٨ أيام أو أكثر. راجع السجلات.')
 window.attOutput=await book(rows);state.status='save';return
 }
 const rows=mode==='verify'?JSON.parse(a):await parse(a)
 const changes=rows.filter(r=>r[5]!==''&&r[4]!==r[5])
 check(changes.length,'لا توجد تعديلات');const date=changes[0][0]
 check(new Set(changes.map(r=>r[1])).size===changes.length&&changes.every(r=>r[0]===date&&r[6]===c&&r[7]==='متاح'&&/^[012]$/.test(r[5])&&/^\d{4}-\d\d-\d\d$/.test(date)),'ارفع تعديلات يوم واحد للشعبة المختارة وتأكد من رموز الحالات')
 const validate=async verify=>{const live=await load(date,c);for(const r of changes){const x=live.find(y=>y[1]===r[1]);check(x&&x[2]===r[2]&&x[3]===r[3]&&x[4]===r[verify?5:4]&&(verify||x[7]==='متاح'),'تعذر تأكيد السجل أو تغيّر منذ السحب. راجع '+date)}return live}
 if(mode==='verify'){await validate(true);state.status='done';return}
 await validate(false)
 window.attCommit=async()=>{try{state.status='busy';stage(changes,await validate(false),c)}catch(e){fail(e)}}
 state.changes=changes;state.msg=date+'\n'+changes.map(r=>r[2]+'   '+r[4]+' ← '+r[5]).join('\n');state.status='review'
 }catch(e){fail(e)}
}
})()
