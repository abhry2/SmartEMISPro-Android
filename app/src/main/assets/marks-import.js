// Local-only workbook import. A prepared import never mutates EMIS until commit(), and commit never saves.
(() => {
  'use strict';
  if(globalThis.SmartEmisImport) return;
  const S='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const P='http://schemas.openxmlformats.org/package/2006/relationships';
  const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const route='/student/assessment/filltaughtstudentmarks';
  const selectors=['Grades','Section','Subject','Assessments'];
  const maxCells={C:4,D:5,E:6,G:7,H:8,I:9};
  const MiB=1024*1024;
  const valueProp=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');
  const clean=(v)=>String(v??'').replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').normalize('NFKC').replace(/\s+/g,' ').trim();
  const digits=v=>clean(v).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٫,،]/g,'.');
  const normal=v=>digits(v).replace(/[\u0640\u064B-\u065F\u0670]/g,'').replace(/\s*[-–—/]\s*/g,'-').toLowerCase();
  const check=(ok,msg)=>{if(!ok)throw Error(msg);};
  const equal=(a,b)=>normal(a)===normal(b);
  const getTable=()=>{const box=document.getElementById('std_list');return box?.querySelector('#assessment_std_list')||box?.querySelector('table');};
  const rowsIn=table=>[...(table?.rows||[])].filter(r=>r.querySelector('a[href*="/Student/Home/StudentProfile/"]'));
  const onRoute=()=>location.origin==='https://emis.unrwa.org'&&location.pathname.toLowerCase().replace(/\/$/,'')===route;
  let selectionChange=null,verifiedSelection=null;
  // Capture the old table before page handlers request a new assessment.
  document.addEventListener('change',e=>{
    if(onRoute()&&e.target?.tagName==='SELECT'&&selectors.includes(e.target.id)){
      const table=getTable();
      selectionChange={table,rows:rowsIn(table),at:performance.now()};
    }
  },true);
  function visible(el){
    for(let p=el;p&&p!==document.documentElement;p=p.parentElement)
      if(p.hidden || getComputedStyle(p).visibility==='hidden' || getComputedStyle(p).display==='none')return false;
    return !!el?.getClientRects().length;
  }
  function number(v){
    const t=digits(v);
    if(!/^\d+(?:\.\d+)?$/.test(t))return null;
    const n=Number(t);
    return Number.isFinite(n)?n:null;
  }
  const safeId=v=>/^\d{1,24}$/.test(v);
  function inputLimit(el,grade){
    const n=String(grade);
    if(el.maxLength>=0&&n.length>el.maxLength)return false;
    if(el.pattern){try{if(!new RegExp('^(?:'+el.pattern+')$','u').test(n))return false;}catch{}}
    if(el.type==='number'){
      const copy=el.cloneNode(false);
      valueProp.set.call(copy,n);
      if(copy.value!==n||copy.validity.rangeOverflow||copy.validity.rangeUnderflow||copy.validity.stepMismatch)return false;
    }
    return true;
  }
  function inspect(assessmentColumn,allowDirty=false){
    check(onRoute(),'افتح صفحة إدخال العلامات في EMIS واختر التقييم قبل استيراد الملف.');
    const controls=selectors.map(id=>document.getElementById(id));
    check(controls.every(x=>x?.tagName==='SELECT'&&!x.disabled&&x.value&&x.value!=='0'),'اختَر الصف والشعبة والمادة والتقييم وانتظر ظهور الجدول.');
    const parsed=globalThis.__smartEmisReadCurrentAssessment(assessmentColumn);
    check(!parsed.error,parsed.error);
    const book=parsed.books[0],assessment=book.assessments[0],col=assessmentColumn(assessment);
    check(Object.hasOwn(maxCells,col),'هذا التقييم لا يطابق أي عمود في الدفتر.');
    const max=book.assessmentMaxMarks[assessment],table=getTable();
    check(max>0&&max<=10000&&visible(table),'لم يتأكد الحد الأعلى أو جدول التقييم في EMIS.');
    const tableRows=rowsIn(table);
    if(selectionChange&&!(verifiedSelection?.table===table&&verifiedSelection.change===selectionChange)){
      const old=selectionChange;
      check(performance.now()-old.at>=350 && (table!==old.table||!old.rows.some(r=>tableRows.includes(r))),
        'تغيّر اختيار التقييم ولم يتأكد تحميل الجدول الجديد. انتظر أو أعد اختيار التقييم.');
    }
    const head=[...(table.tHead?.rows[table.tHead.rows.length-1]?.cells||[])].map(x=>normal(x.textContent));
    const markCols=head.flatMap((name,i)=>/درج|علام|mark|grade|score/.test(name)&&!/اخر|آخر|محفوظ|عليا|قصوى|غياب|max|saved|absen/.test(name)?[i]:[]);
    const savedCols=head.flatMap((name,i)=>/اخر.*درج.*محفوظ|آخر.*درج.*محفوظ|last.*saved.*(mark|grade)/.test(name)?[i]:[]);
    check(markCols.length===1&&savedCols.length<=1,'تعذّر التحقق من عمود العلامات في جدول EMIS.');
    const markCol=markCols[0],savedCol=savedCols[0],rows=new Map();
    for(const row of tableRows){
      if(!visible(row))continue;
      const links=row.querySelectorAll('a[href*="/Student/Home/StudentProfile/"]');
      const student=links[0],url=student&&new URL(student.href,location.href);
      const id=url?.pathname.match(/^\/Student\/Home\/StudentProfile\/(\d+)\/?$/i)?.[1];
      const name=clean(student?.textContent);
      check(links.length===1&&url.origin===location.origin&&safeId(id)&&name&&!rows.has(id),'تعذّرت مطابقة صفوف الطلاب في EMIS.');
      const cell=row.cells[markCol];
      check(cell&&cell.colSpan===1,'بنية أعمدة العلامات غير واضحة.');
      const fields=[...cell.querySelectorAll('input')].filter(el=>
        ['text','number'].includes(el.type)&&visible(el)&&!/غياب|absen|student|طالب|(?:^|[_-])id(?:$|[_-])/i.test(el.name+' '+el.id));
      check(fields.length<=1,'أكثر من حقل علامة في صف طالب؛ لم يُستورد الملف.');
      const el=fields[0]||null;
      const old=el?el.value:null;
      const saved=savedCol===undefined?null:clean(row.cells[savedCol]?.textContent);
      if(el&&!allowDirty){
        const orig=clean(old),def=clean(el.defaultValue);
        const equivalent=(a,b)=>a===b||(number(a)!==null&&number(a)===number(b));
        // The ordinary EMIS save can update its separate saved column without changing defaultValue.
        const differs=orig&&number(saved)!==null?!equivalent(orig,saved):!equivalent(orig,def);
        check(!differs,'يوجد تعديل غير محفوظ في الجدول. راجعه أو احفظه في EMIS.');
      }
      const absent=parsed.books[0].students.find(s=>s.studentId===id)?.marks[assessment]?.absence;
      rows.set(id,{row,el,name,old,saved,absent});
    }
    const ids=book.students.map(x=>x.studentId);
    check(ids.length===rows.size&&ids.every(id=>rows.has(id)),'جدول الطلبة غير مكتمل أو غير ظاهر بالكامل.');
    return {book,parsed,assessment,col,max,table,controls,rows,selectionChange,hasSavedColumn:savedCol!==undefined,
      key:JSON.stringify([location.href,controls.map(x=>[x.value,clean(x.selectedOptions[0].textContent)]),max,[...rows].map(([id,r])=>[id,r.name,r.old,r.saved,r.absent])])};
  }
  // Preflight the central directory before handing any bytes to JSZip. Limit actual inflated bytes again while decoding.
  function archive(bytes){
    check(bytes?.BYTES_PER_ELEMENT===1&&bytes.byteLength>=22&&bytes.byteLength<=8*MiB,'ملف Excel غير صالح أو أكبر من 8 ميغابايت.');
    const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16=i=>d.getUint16(i,true),u32=i=>d.getUint32(i,true);
    let end=-1;
    for(let i=d.byteLength-22;i>=Math.max(0,d.byteLength-65557);i--){
      if(u32(i)===0x06054b50&&i+22+u16(i+20)===d.byteLength){end=i;break;}
    }
    const err='بنية ملف Excel غير مدعومة أو غير آمنة.';
    check(end>=0&&u16(end+4)===0&&u16(end+6)===0,err);
    const count=u16(end+10),start=u32(end+16),size=u32(end+12);
    check(count>0&&count<=512&&u16(end+8)===count&&start+size===end,err);
    const members=new Map();
    let cursor=start,total=0;
    for(let j=0;j<count;j++){
      check(cursor+46<=end&&u32(cursor)===0x02014b50,err);
      const flags=u16(cursor+8), method=u16(cursor+10), csize=u32(cursor+20),usize=u32(cursor+24);
      const nameLen=u16(cursor+28), extra=u16(cursor+30), comment=u16(cursor+32),off=u32(cursor+42);
      const next=cursor+46+nameLen+extra+comment;
      check(!(flags&1)&&[0,8].includes(method)&&nameLen>0&&nameLen<=256&&next<=end&&usize<=2*MiB&&off+30<=start&&u32(off)===0x04034b50,err);
      const localNameLen=u16(off+26), data=off+30+localNameLen+u16(off+28);
      check(localNameLen===nameLen&&data+csize<=start&&u16(off+8)===method,err);
      const chars=bytes.subarray(cursor+46,cursor+46+nameLen);
      check(chars.every((v,i)=>v===bytes[off+30+i]),err);
      const name=new TextDecoder('utf-8',{fatal:true}).decode(chars);
      check(!members.has(name)&&!name.includes('\\')&&!name.includes('\0')&&!name.startsWith('/')&&name.split('/').every(x=>x!=='.'&&x!=='..'),err);
      total+=usize;
      check(total<=32*MiB,err);
      members.set(name,usize);
      cursor=next;
    }
    check(cursor===end,err);
    return members;
  }
  async function parts(bytes){
    const entries=archive(bytes),zip=await globalThis.JSZip.loadAsync(bytes);
    const get=async(name,ns,root)=>{
      const file=zip.file(name),size=entries.get(name);
      check(file&&size>=1,'ملف Excel ناقص أو غير مدعوم.');
      const text=await new Promise((resolve,reject)=>{
        const stream=file.internalStream('uint8array'), chunks=[];
        let used=0,failed=false;
        stream.on('data',chunk=>{
          used+=chunk.length;
          if(used>size){failed=true;stream.pause();reject(Error('تجاوز محتوى الملف الحجم المتوقع.'));}
          else chunks.push(chunk);
        }).on('error',reject).on('end',()=>{
          if(failed)return;
          if(used!==size){reject(Error('ملف Excel تالف.'));return;}
          try{
            const buf=new Uint8Array(used);let at=0;
            for(const chunk of chunks){buf.set(chunk,at);at+=chunk.length;}
            resolve(new TextDecoder('utf-8',{fatal:true}).decode(buf));
          }catch(e){reject(e);}
        }).resume();
      });
      check(!/<!DOCTYPE|<!ENTITY/i.test(text),'ملف Excel يحتوي محتوى غير مدعوم.');
      const doc=new DOMParser().parseFromString(text,'application/xml'),el=doc.documentElement;
      check(el.namespaceURI===ns&&el.localName===root&&!doc.getElementsByTagName('parsererror').length,'تعذّر قراءة بيانات ملف Excel.');
      return el;
    };
    return {get,entries};
  }
  const children=(el,name,ns=S)=>[...el.children].filter(c=>c.localName===name&&c.namespaceURI===ns);
  const localTarget=(target,re)=>{const path=target?.replace(/^\//,'');return re.test(path||'')?path:'';};
  const textNodes=el=>[...el.getElementsByTagNameNS(S,'t')].filter(t=>!t.closest('rPh')).map(t=>t.textContent).join('');
  function cellValue(c,strings){
    if(!c)return {text:'',type:'blank'};
    const expr=children(c,'f'),kind=c.getAttribute('t')||'n';
    check(!expr.length,'خانة علامة أو بيانات تعريف تحتوي معادلة؛ استخدم قيمًا فقط.');
    const v=children(c,'v');
    check(v.length<=1,'ملف Excel يحتوي خلايا غير صحيحة.');
    if(kind==='inlineStr'){
      const inline=children(c,'is');
      check(inline.length<=1&&!v.length,'ملف Excel يحتوي خلايا غير صحيحة.');
      return {text:clean(inline[0]&&textNodes(inline[0])),type:'text'};
    }
    const value=clean(v[0]?.textContent);
    if(!value)return {text:'',type:'blank'};
    if(kind==='s'){
      check(/^\d{1,6}$/.test(value)&&Number(value)<strings.length,'تعذّر قراءة النص في ملف Excel.');
      return {text:clean(strings[Number(value)]),type:'text'};
    }
    check(kind==='n'||kind==='str','الدفتر يحتوي نوع خلية غير صالح للعلامة أو بيانات الطالب.');
    return {text:value,type:kind==='n'?'n':'text'};
  }
  async function readSheets(bytes){
    const {get,entries}=await parts(bytes);
    const w=await get('xl/workbook.xml',S,'workbook'),rel=await get('xl/_rels/workbook.xml.rels',P,'Relationships');
    const sheetGroup=children(w,'sheets');
    check(sheetGroup.length===1,'الدفتر لا يحتوي قائمة أوراق صالحة.');
    const sheets=children(sheetGroup[0],'sheet'),matches=[];
    const rels=children(rel,'Relationship',P),byRel=new Map();
    for(const r of rels){
      const id=r.getAttribute('Id');
      check(id&&!byRel.has(id),'الدفتر يحتوي روابط متكررة.');
      byRel.set(id,r);
    }
    const shared=rels.filter(r=>r.getAttribute('Type')===R+'/sharedStrings');
    check(shared.length<=1,'الدفتر يحتوي قوائم نصوص متعددة.');
    let strings=[];
    if(shared.length){
      const r=shared[0],t=r.getAttribute('Target');
      const name=t?.startsWith('/')?t.slice(1):'xl/'+t;
      check(r.getAttribute('TargetMode')!=='External'&&name==='xl/sharedStrings.xml','تعذّر التحقق من نصوص الدفتر.');
      strings=children(await get(name,S,'sst'),'si').map(textNodes);
    }
    check(sheets.length>0&&sheets.length<=121,'عدد أوراق الدفتر غير مدعوم.');
    const seenFiles=new Set();
    for(const s of sheets){
      const r=byRel.get(s.getAttributeNS(R,'id'));
      check(r&&r.getAttribute('TargetMode')!=='External'&&r.getAttribute('Type')===R+'/worksheet','رابط صفحة Excel غير مدعوم.');
      const t=r.getAttribute('Target');
      const target=localTarget(t?.startsWith('/')?t:'xl/'+t,/^xl\/worksheets\/sheet\d+\.xml$/);
      check(target&&entries.has(target)&&!seenFiles.has(target),'أوراق الدفتر غير صالحة أو مكررة.');
      seenFiles.add(target);
      const sheet=await get(target,S,'worksheet'),data=children(sheet,'sheetData');
      check(data.length===1,'ورقة الدفتر غير سليمة.');
      const grid=new Map(), rowIds=new Set();
      for(const row of children(data[0],'row')){
        const ri=row.getAttribute('r');
        check(/^\d{1,7}$/.test(ri)&&!rowIds.has(ri),'الدفتر يحتوي صفوفًا مكررة أو غير صحيحة.');
        rowIds.add(ri);
        for(const cell of children(row,'c')){
          const ref=cell.getAttribute('r'),m=ref?.match(/^([A-Z]{1,3})(\d{1,7})$/);
          check(m&&m[2]===ri&&!grid.has(ref),'الدفتر يحتوي خلايا مكررة أو غير صحيحة.');
          grid.set(ref,cell);
        }
      }
      const read=k=>cellValue(grid.get(k),strings).text;
      if(read('M1')!=='SMART_EMIS_GRADEBOOK_V2')continue;
      const context=[read('N1'),read('O1'),read('P1')];
      check(context.every(Boolean),'ورقة علامات بلا تعريف كامل للصف والشعبة والمادة.');
      matches.push({grid,read,context});
    }
    return matches;
  }
  function validateSheet(sheet,before,{noFields=false,allowEmpty=false}={}){
    const {grid,read}=sheet;
    check(read('L2')==='Student_ID','أعمدة تعريف الطلبة في الدفتر مفقودة.');
    for(const [cell,live,label] of [['M2',before.parsed.academicYear,'السنة الدراسية'],['N2',before.parsed.teacherName,'المعلم'],['O2',before.parsed.schoolName||before.book.school,'المدرسة']]){
      const inFile=read(cell);
      check(!inFile||!live||equal(inFile,live),`بيانات ${label} في الدفتر لا تطابق EMIS.`);
    }
    const row=maxCells[before.col],label=read('N'+row);
    check(!label||equal(label,before.assessment),'اسم التقييم في الدفتر لا يطابق التقييم المفتوح.');
    const fileMax=read('M'+row),fileBound=number(fileMax);
    check(!fileMax||(fileBound!==null&&fileBound>0&&fileBound<=10000),'الحد الأعلى المسجل في الدفتر غير صالح.');
    const heading=read(before.col+'2'),hMatch=heading.match(/\(\s*([^()]*)\s*\)\s*$/), headerBound=hMatch?number(hMatch[1]):null;
    check(headerBound===null||headerBound>0&&headerBound<=10000,'الحد الأعلى في عنوان التقييم غير صالح.');
    check(fileBound===null||headerBound===null||fileBound===headerBound,'الحد الأعلى في عنوان التقييم لا يطابق الرقم المخزن في الدفتر.');
    const allowed=Math.min(before.max,fileBound??Infinity,headerBound??Infinity);
    const plan=[],seen=new Set();
    for(const key of grid.keys()){
      const m=key.match(/^(B|L|C|D|E|G|H|I)(\d+)$/);
      if(m&&Number(m[2])>52){
        const c=grid.get(key);
        // The original template has summary formula cells below the roster. Do not treat them as student entries.
        if(/^[BL]/.test(key)&&Number(m[2])>57)check(!read(key),'الدفتر يحتوي صفوفًا إضافية خارج نطاق الطلبة.');
        if(/^[CDEGHI]/.test(key)&&Number(m[2])>57)check(!read(key),'الدفتر يحتوي علامات خارج نطاق صفوف الطلبة.');
      }
    }
    for(let r=3;r<=52;r++){
      const id=read('L'+r),name=read('B'+r),raw=read(before.col+r);
      if(!id&&!name&&!raw)continue;
      check(safeId(id)&&!seen.has(id)&&before.rows.has(id)&&equal(name,before.rows.get(id).name),'أسماء أو أرقام الطلبة في الدفتر لا تطابق سجل الشعبة.');
      seen.add(id);
      if(!raw)continue; // A blank never clears a saved mark.
      const grade=number(raw),live=before.rows.get(id);
      check(grade!==null&&grade<=allowed,`توجد علامة غير رقمية أو أعلى من الحد المسموح (${allowed}). لم تتغيّر أي علامة.`);
      check(live.absent!=='true'&&(noFields||live.el&&!live.el.disabled&&!live.el.readOnly&&inputLimit(live.el,grade)),'هناك علامة لحقل مقفل أو طالب غائب أو قيمة لا يقبلها حقل EMIS.');
      plan.push({id,grade,el:live.el});
    }
    check(seen.size===before.rows.size,'الدفتر لا يحتوي جميع طلبة الشعبة المفتوحة؛ لم تتغيّر أي علامة.');
    check(allowEmpty||plan.length>0,'لا توجد علامات في عمود التقييم المفتوح في هذا الملف.');
    return {plan,allowed};
  }
  function same(a,b){
    return a.table===b.table&&a.selectionChange===b.selectionChange&&a.key===b.key&&a.controls.every((x,i)=>x===b.controls[i])&&
      [...a.rows].every(([id,r])=>{
        const n=b.rows.get(id);
        return n&&r.row===n.row&&r.el===n.el&&r.old===n.old&&r.saved===n.saved&&r.absent===n.absent;
      });
  }
  async function prepare(bytes,assessmentColumn){
    check(typeof globalThis.__smartEmisReadCurrentAssessment==='function'&&typeof assessmentColumn==='function','مكوّن التحقق من التقييم غير جاهز.');
    const before=inspect(assessmentColumn);
    const matches=(await readSheets(bytes)).filter(s=>ctxKey(s.context)===bookKey(before.book));
    check(matches.length===1,'لم نجد صفحة واحدة تطابق الصف والشعبة والمادة المفتوحة في EMIS.');
    const {plan,allowed}=validateSheet(matches[0],before);
    await new Promise(r=>setTimeout(r,500));
    check(same(before,inspect(assessmentColumn)),'تغيّر جدول التقييم أثناء قراءة الملف. أعد المحاولة.');
    const count=plan.length;
    let used=false;
    return {count,summary:`${before.book.grade} / ${before.book.section} / ${before.book.subject}\n${before.assessment}\n${count} علامة، الحد المسموح ${allowed}\nالخلايا الفارغة لا تُمس. راجع القيم قبل الضغط على حفظ في EMIS.`,
      commit(){
        check(!used,'استُخدم هذا الاستيراد بالفعل.');
        used=true;
        const live=inspect(assessmentColumn);
        check(same(before,live),'تغيّر جدول التقييم بعد المعاينة. أعد استيراد الملف.');
        for(const {id,grade,el} of plan){
          const r=live.rows.get(id);
          check(el.isConnected&&r.el===el&&!el.disabled&&!el.readOnly&&r.absent!=='true'&&grade<=live.max&&inputLimit(el,grade),'تعذّرت مطابقة حقول العلامات. لم تتغيّر أي علامة.');
        }
        writePlan(plan);
        return {count};
      }};
  }
  function writePlan(plan){
    const filled=[];
    try{
      for(const item of plan){
        filled.push([item.el,valueProp.get.call(item.el)]);
        valueProp.set.call(item.el,String(item.grade)); // No input/change events or save requests.
        check(valueProp.get.call(item.el)===String(item.grade),'رفض حقل EMIS القيمة.');
      }
    }catch(e){
      for(const [el,old] of filled)valueProp.set.call(el,old);
      throw e;
    }
  }
  const ctxKey=labels=>JSON.stringify(labels.map(normal));
  const bookKey=book=>ctxKey([book.grade,book.section,book.subject]);
  const realClick=HTMLElement.prototype.click;
  const markKey=value=>{
    const t=digits(value);
    if(t===''||/^[—–-]+$/.test(t))return 'empty';
    const n=number(t);
    return n===null?null:'n:'+n;
  };
  const selectionKey=s=>JSON.stringify([s.assessment,s.col,s.max,...s.controls.map(e=>[e.value,clean(e.selectedOptions[0]?.textContent)])]);
  const clickable=e=>!e.disabled&&!e.closest('[inert],[aria-disabled="true"],[aria-hidden="true"]')&&visible(e)&&
    getComputedStyle(e).pointerEvents!=='none'&&getComputedStyle(e).opacity!=='0';
  const buttonText=e=>clean(e instanceof HTMLInputElement?e.value:e.textContent).toLowerCase();
  const dialogs=()=>[...document.querySelectorAll('dialog[open],[role="dialog"],.modal.show,.modal.in,.swal2-popup.swal2-show')]
    .filter(e=>visible(e)&&e.getAttribute('aria-hidden')!=='true')
    .filter((e,_,all)=>!all.some(d=>e!==d&&e.contains(d)));
  function saveControl(snapshot){
    const box=document.getElementById('std_list');
    check(box?.contains(snapshot.table),'ما قدرنا نحدد حاوية جدول التقييم.');
    const markInputs=[...snapshot.rows.values()].map(r=>r.el).filter(Boolean);
    const form=snapshot.table.closest('form')||markInputs[0]?.form||null;
    check(markInputs.length&&markInputs.every(e=>e.form===form),'مش كل حقول العلامات تابعة لنفس نموذج الحفظ.');
    const buttonSelector='button,input[type="button"],input[type="submit"]';
    // Standard form ownership covers DOM descendants and explicit form= bindings.
    // For form-less EMIS tables, only a button-type control inside the exact region verified by the collector is eligible.
    const scope=form?[...form.elements]:[...box.querySelectorAll(buttonSelector)];
    const possible=scope.filter(e=>e.matches(buttonSelector)&&e.form===form&&clickable(e)&&/^(?:حفظ|save)$/.test(buttonText(e)));
    if(form&&form.id){
      for(const e of document.querySelectorAll(buttonSelector)){
        if(e.form===form&&!possible.includes(e)&&clickable(e)&&/^(?:حفظ|save)$/.test(buttonText(e)))possible.push(e);
      }
    }
    check(possible.length===1,'ما في زر حفظ واحد وواضح مرتبط بجدول التقييم.');
    const button=possible[0];
    if(!form){
      check(button.type==='button'&&!button.hasAttribute('form')&&!button.hasAttribute('formaction')&&!button.hasAttribute('formtarget')&&
        !button.hasAttribute('href')&&box.querySelectorAll('table').length===1,
        'زر الحفظ داخل حاوية التقييم غير مربوط بطريقة واضحة.');
      return {button,form:null};
    }
    const target=button.getAttribute('formtarget')??form.getAttribute('target')??'';
    const action=button.getAttribute('formaction')??form.getAttribute('action')??location.href;
    const endpoint=new URL(action,location.href);
    check((!target||target==='_self')&&endpoint.origin===location.origin&&/^\/student\/assessment\//i.test(endpoint.pathname)&&!endpoint.username&&!endpoint.password,
      'وجهة نموذج الحفظ غير واضحة أو مش من صفحة تقييمات EMIS.');
    if(button.type==='submit'){
      const method=normal(button.getAttribute('formmethod')||form.getAttribute('method')||'get');
      check(method==='post','نموذج الحفظ ما بيستخدم طريقة حفظ واضحة.');
    }
    return {button,form};
  }
  function confirmControl(dialog){
    const question=normal(dialog.textContent);
    check(/حفظ|sav(?:e|ing)/.test(question)&&/هل|متاكد|متأكد|تأكيد|are you sure|confirm/i.test(question),
      'ظهر تأكيد غير واضح بعد الحفظ. راجع وضع التقييم يدويًا.');
    const candidates=[...dialog.querySelectorAll('button,input[type="button"],input[type="submit"]')].filter(e=>
      clickable(e)&&/^(?:نعم\s*[،,]?\s*استمر|yes\s*[,]?\s*continue)$/i.test(buttonText(e)));
    check(candidates.length===1,'ما تأكد زر «نعم، استمر» في نافذة حفظ EMIS.');
    return candidates[0];
  }
  function autoSnapshot(before,plan){
    const expected=new Map(), untouched=new Map(), byId=new Map(plan.map(p=>[p.id,p]));
    for(const [id,r] of before.rows){
      const saved=markKey(r.saved);
      check(saved!==null,'في علامة محفوظة بصيغة غير واضحة؛ توقّف الحفظ.');
      const checks=[...r.row.querySelectorAll('input[type="checkbox"],input[type="radio"]')];
      check(checks.every(e=>e.disabled||e.checked===e.defaultChecked),'يوجد تعديل محلي في الغياب أو خيار آخر؛ لم يتم الحفظ.');
      const p=byId.get(id);
      const input=r.el?markKey(r.old):null;
      // Even untouched hidden/empty values must not be submitted over an existing saved mark.
      check(!r.el||r.el.disabled||r.el.readOnly||input===saved,'يوجد حقل علامة مختلف عن آخر علامة محفوظة؛ لم يتم الحفظ.');
      expected.set(id,{name:r.name,value:p?'n:'+p.grade:saved,absence:r.absent});
      untouched.set(id,{row:r.row,el:r.el,old:r.old,checks:checks.map(e=>[e,e.checked])});
    }
    return {expected,untouched,selection:selectionKey(before),controlValues:before.controls.map(e=>e.value)};
  }
  const equalValues=(s,expected)=>s.hasSavedColumn&&s.rows.size===expected.size&&[...expected].every(([id,target])=>{
    const r=s.rows.get(id);
    return r&&equal(r.name,target.name)&&markKey(r.saved)===target.value&&r.absent===target.absence;
  });
  function assertStaged(before,s,guard,plan){
    const desired=new Map(plan.map(p=>[p.id,String(p.grade)]));
    check(s.table===before.table&&s.rows.size===guard.untouched.size&&before.controls.every((e,i)=>e===s.controls[i])&&
      selectionKey(s)===guard.selection,'تغيّر جدول التقييم قبل إرسال الحفظ.');
    for(const [id,old] of guard.untouched){
      const r=s.rows.get(id);
      check(r&&r.row===old.row&&r.el===old.el&&equal(r.name,guard.expected.get(id).name)&&
        markKey(r.saved)===markKey(before.rows.get(id).saved)&&r.absent===guard.expected.get(id).absence&&
        (desired.has(id)?r.old===desired.get(id):r.old===old.old)&&
        old.checks.every(([e,v])=>e.isConnected&&e.checked===v),
        'لم تتأكد العلامات المعروضة أو تغيّر حقل غير مستهدف؛ توقّف الحفظ.');
    }
  }
  async function prepareAll(bytes,assessmentColumn,isCancelled=()=>false,onProgress=()=>{},diagnostic=()=>{}){
    check(onRoute()&&typeof globalThis.SmartEmisBatch?.openVerified==='function','افتح صفحة إدخال العلامات في EMIS أولًا.');
    const stop=()=>check(!isCancelled()&&onRoute(),'توقفت مطابقة دفتر العلامات.');
    stop();
    const sheets=await readSheets(bytes);
    check(sheets.length>0,'الملف لا يحتوي على أوراق علامات Smart EMIS.');
    const seenContexts=new Set(),jobs=[];
    const reportCode=(tag,i=0,n=0)=>{try{diagnostic(tag,i,n);}catch(_){}};
    const verifiedTeacherName=()=>clean(document.querySelector('.profile-data-name')?.textContent);
    const names=sheets.map(sheet=>sheet.read('N2'));
    reportCode('IMPORT_IDENTITY_CHECK',sheets.length);
    if(!names.every(Boolean))reportCode('IMPORT_IDENTITY_MISSING_FILE');
    check(names.every(Boolean),'في ورقة علامات ما فيها اسم المعلم؛ لم يبدأ الرفع.');
    if(!names.every(n=>equal(n,names[0])))reportCode('IMPORT_IDENTITY_MIXED_FILE');
    check(names.every(n=>equal(n,names[0])),'الدفتر يحتوي أسماء معلمين مختلفة؛ لم يبدأ الرفع.');
    const teacherAtStart=verifiedTeacherName();
    if(!teacherAtStart)reportCode('IMPORT_IDENTITY_MISSING_LIVE');
    check(teacherAtStart,'ما قدرنا نقرأ اسم المعلم الحالي من EMIS؛ لم يبدأ الرفع.');
    if(!equal(teacherAtStart,names[0]))reportCode('IMPORT_IDENTITY_MISMATCH');
    check(equal(teacherAtStart,names[0]),'اسم المعلم في الدفتر لا يطابق حساب EMIS؛ لم يبدأ الرفع.');
    reportCode('IMPORT_IDENTITY_MATCHED',sheets.length);
    let count=0;
    for(const sheet of sheets){
      stop();
      const {read,grid,context}=sheet,key=ctxKey(context);
      check(!seenContexts.has(key),'يوجد تكرار لنفس الصف والشعبة والمادة في الدفتر.');
      seenContexts.add(key);
      check(read('L2')==='Student_ID','ورقة علامات بلا عمود تعريف الطلبة.');
      const [grade,section,subject]=context,book={grade,section,subject};
      const rows=[],frequency=new Map();
      for(let i=3;i<=52;i++){
        const id=read('L'+i),name=read('B'+i);
        rows.push({i,id,name});
        if(id)frequency.set(id,(frequency.get(id)||0)+1);
      }
      for(const cell of grid.keys()){
        if(/^(?:B|L|C|D|E|G|H|I)\d+$/.test(cell)&&Number(cell.replace(/^[A-Z]+/,''))>57)
          check(!read(cell),'الدفتر يحتوي علامات أو أسماء خارج نطاق صفوف الطلبة.');
      }
      for(const [col,n] of Object.entries(maxCells)){
        const labels=rows.filter(r=>grid.has(col+r.i));
        const values=[];
        for(const row of labels){
          let raw;
          try{raw=read(col+row.i);}catch(_){values.push({...row,invalid:true});continue;}
          if(raw)values.push({...row,grade:number(raw)});
        }
        if(!values.length)continue;
        const a=read('N'+n),head=read(col+'2'), bound=read('M'+n), fileMax=number(bound);
        const end=head.match(/\(\s*([^()]*)\s*\)\s*$/), visibleMax=end?number(end[1]):null;
        const badMax=!!bound&&(fileMax===null||fileMax<=0||fileMax>10000)||visibleMax!==null&&(visibleMax<=0||visibleMax>10000)||
          fileMax!==null&&visibleMax!==null&&fileMax!==visibleMax;
        const max=Math.min(fileMax??Infinity,visibleMax??Infinity);
        const period={C:'تقييم 1 / فصل 1',D:'تقييم 2 / فصل 1',E:'نهائي / فصل 1',G:'تقييم 1 / فصل 2',H:'تقييم 2 / فصل 2',I:'نهائي / فصل 2'}[col];
        const label=[grade,section,subject,a||period].join(' / ');
        const meta={academicYear:read('M2'),teacherName:read('N2'),school:read('O2')};
        jobs.push({book,key,col,a,label,meta,max,badMax,values,frequency});
        count+=values.length;
      }
    }
    check(count>0,'لا توجد علامات مدخلة في ملف Excel.');
    const grades=()=>[...(document.getElementById('Grades')?.options||[])].filter(o=>!o.disabled&&!/^(?:0|-1)?$/.test(o.value)).map(o=>normal(o.textContent));
    const deadline=performance.now()+1800;
    while(!grades().length&&performance.now()<deadline){stop();await new Promise(r=>setTimeout(r,120));}
    const available=new Set(grades()),sampleGrades=[...new Set(jobs.map(j=>normal(j.book.grade)))].slice(0,3);
    const teacher=teacherAtStart;
    const school=clean(document.getElementById('School')?.selectedOptions?.[0]?.textContent||
      document.querySelector('.profile-data .profile-data-title')?.textContent);
    const year=clean([...document.querySelectorAll('a[href="/"]')]
      .find(el=>/^\d{4}\s*[-–—/]\s*\d{4}$/.test(digits(el.textContent)))?.textContent);
    const identityConflict=job=>[[teacher,job.meta.teacherName],[school,job.meta.school],[year,job.meta.academicYear]]
      .some(([live,file])=>Boolean(live&&file&&!equal(live,file)));
    check(jobs.some(job=>!identityConflict(job)),'هوية المعلم أو المدرسة أو السنة لا تطابق هذا الدفتر.');
    const confirmed=sampleGrades.filter(g=>available.has(g)).length;
    // A small, read-only scope check: compare a sample of offered grades and, when
    // a section list is already visible for one of them, compare up to two sections.
    // Do not request any evaluation before the teacher confirms. Real checks are per target.
    const g=document.getElementById('Grades'),sec=document.getElementById('Section');
    const activeGrade=normal(g?.selectedOptions?.[0]?.textContent);
    const activeSections=new Set([...(sec?.options||[])].filter(o=>!o.disabled&&!/^(?:0|-1)?$/.test(o.value)).map(o=>normal(o.textContent)));
    const sampleSections=[...new Set(jobs.filter(j=>normal(j.book.grade)===activeGrade).map(j=>normal(j.book.section)))].slice(0,2);
    const scope=available.size?`عينة الصفوف المطابقة ${confirmed}/${sampleGrades.length}`:'قائمة الصفوف لم تجهز لفحص العينة';
    const scopeSections=activeSections.size&&sampleSections.length?`، والشعب الظاهرة ${sampleSections.filter(s=>activeSections.has(s)).length}/${sampleSections.length}`:'';
    if(available.size)check(jobs.some(j=>available.has(normal(j.book.grade))),'لا يظهر أي صف مطابق للدفتر في قوائم EMIS الحالية.');
    onProgress(1,1,sheets.length,'فحص سريع للملف',{percent:100});
    diagnostic('LAZY_FILE_READY',sheets.length,jobs.length);
    let index=0,busy=false,halted=false,verifiedCount=0,skipped=0,skippedMarks=0,reportOmitted=0;
    const notes=[];
    const record=(job,reason,count)=>{
      if(count>0)notes.push({context:job.label,reason,count});
    };
    const counts=()=>({done:index,total:jobs.length,complete:index===jobs.length,next:jobs[index]?.label||'',skipped,skippedMarks,verifiedCount,
      ...(index===jobs.length?{report:notes.slice(0,120),reportOmitted:Math.max(0,notes.length-120)}:{})});
    const unlocked=()=>check(!busy,'انتظر حتى تكتمل العملية الحالية.');
    const skip=(job,reason)=>{
      record(job,reason,job.values.length);
      skipped++;skippedMarks+=job.values.length;index++;
      return {...counts(),count:0,context:job.label,skippedStep:true,reason};
    };
    const stableMeta=(job,live)=>{
      const fields=[[job.meta.academicYear,live.parsed.academicYear],[job.meta.school,live.parsed.schoolName||live.book.school]];
      return equal(verifiedTeacherName(),teacherAtStart)&&fields.every(([a,b])=>!a||Boolean(b&&equal(a,b)));
    };
    async function open(job,label=job.a){
      stop();
      check(equal(verifiedTeacherName(),teacherAtStart),'تغيّر اسم المعلم أثناء جلسة الرفع.');
      const verified=await globalThis.SmartEmisBatch.openVerified(job.book,label||{column:job.col},assessmentColumn,()=>isCancelled()||!onRoute(),
        (tag,n,t)=>reportCode('IMPORT_'+tag,n,t));
      stop();
      check(verified?.proof?.table===getTable(),'تعذّر ربط جدول التقييم بالقراءة الجديدة.');
      verifiedSelection={table:verified.proof.table,change:selectionChange};
      return inspect(assessmentColumn);
    }
    function matched(job,live){
      check(bookKey(live.book)===job.key&&live.col===job.col&&(!job.a||equal(live.assessment,job.a)),'تغيّر الصف أو الشعبة أو التقييم أثناء فتح الجدول.');
      if(!stableMeta(job,live))return {rejected:'تعذّر تأكيد تطابق السنة الدراسية أو المعلم أو المدرسة.'};
      if(!live.hasSavedColumn)return {rejected:'عمود آخر علامة محفوظة غير ظاهر.'};
      const allowed=Math.min(job.max,live.max);
      const reasons=new Map(),plan=[];
      const miss=reason=>reasons.set(reason,(reasons.get(reason)||0)+1);
      for(const v of job.values){
        const r=live.rows.get(v.id);
        if(!safeId(v.id)||job.frequency.get(v.id)!==1||!r||(v.name&&r.name&&!equal(r.name,v.name))){
          miss('رقم الطالب غير مطابق أو الاسم المدرج متعارض');continue;
        }
        if(v.invalid||v.grade===null||v.grade>allowed){miss('علامة غير صالحة أو تتجاوز الحد الأعلى');continue;}
        if(!r.el||!r.el.isConnected||r.el.disabled||r.el.readOnly||r.absent==='true'||!inputLimit(r.el,v.grade)){
          miss('حقل مقفل أو طالب غائب أو قيمة لا يقبلها الحقل');continue;
        }
        plan.push({id:v.id,name:v.name,grade:v.grade,el:r.el});
      }
      return {plan,reasons};
    }
    const openError=e=>String(e?.message||e);
    return {count,assessments:jobs.length,scope,
      summary:`الملف يحتوي ${sheets.length} ورقة و${count} خلية علامة في ${jobs.length} تقييم. ${scope}${scopeSections}. ستتم المطابقة عند فتح كل تقييم؛ لن تُعبّأ إلا العلامات لطلاب بأرقام مطابقة، ومن دون تعارض بالاسم، والخلايا الفارغة لا تُمس.`,
      async stageNext(){
        unlocked();busy=true;
        let submitted=false, rollback=null, job=jobs[index],stage='IMPORT_OPEN_TARGET';
        const code=(tag)=>{stage=tag;reportCode(tag,index+1,jobs.length);};
        try{
          check(!halted,'توقّفت الجلسة بعد خطوة حفظ غير مؤكدة. لا تعِد الحفظ قبل مراجعة EMIS.');
          if(!job)return counts();
          if(identityConflict(job))return skip(job,'المعلم أو المدرسة أو السنة لا تطابق الدفتر.');
          if(job.badMax)return skip(job,'الحد الأعلى داخل الملف غير صالح أو غير متسق.');
          let live;
          code('IMPORT_OPEN_TARGET');
          try{live=await open(job);}
          catch(e){
            stop();
            const msg=openError(e);
            if(/غير موجود|تعذّر مطابقة خيار|لم يُعرض التقييم المطلوب|لا تطابق دفتر العلامات/.test(msg))
              return skip(job,'لا يوجد صف أو شعبة أو مادة أو تقييم مطابق في EMIS.');
            reportCode('IMPORT_OPEN_RETRY',index+1,jobs.length);
            return {...counts(),context:job.label,retry:true,error:msg};
          }
          code('IMPORT_TABLE_MATCH');
          const {rejected,plan,reasons}=matched(job,live);
          if(rejected)return skip(job,rejected);
          if(!plan.length)return skip(job,[...reasons.keys()].join('، ')||'لم تُطابق أي علامة.');
          const changed=plan.filter(p=>number(live.rows.get(p.id)?.saved)!==p.grade);
          const advance=()=>{
            for(const [reason,n] of reasons){record(job,reason,n);skippedMarks+=n;}
            index++;verifiedCount++;
          };
          if(!changed.length){
            advance();
            return {...counts(),alreadySaved:true,count:0,context:job.label};
          }
          code('IMPORT_GUARD_UNTOUCHED');
          const guard=autoSnapshot(live,plan);
          check(dialogs().length===0,'أغلق نافذة EMIS المفتوحة قبل تجهيز التقييم.');
          code('IMPORT_SAVE_READY');
          const {button}=saveControl(live);
          code('IMPORT_SAVE_BOUND');
          assertStaged(live,inspect(assessmentColumn),guard,[]);
          stop();
          rollback=changed.map(p=>[p.el,valueProp.get.call(p.el)]);
          writePlan(changed);
          const filled=inspect(assessmentColumn,true);
          assertStaged(live,filled,guard,changed);
          check(saveControl(filled).button===button&&dialogs().length===0,'زر الحفظ تغيّر أثناء تجهيز العلامات.');
          stop();
          // Exactly one ordinary EMIS Save click. Never repeat this submission in any state.
          submitted=true;
          code('IMPORT_SAVE_CLICK');
          realClick.call(button);
          const end=Date.now()+15000;
          let modalConfirmed=false,ackHits=0;
          while(Date.now()<end){
            await new Promise(r=>setTimeout(r,250));
            stop();
            const currentControls=selectors.map(id=>document.getElementById(id));
            check(currentControls.every((el,i)=>el===live.controls[i]&&el.value&&el.value===guard.controlValues[i]),'تغيّرت عناصر التقييم بعد ضغط حفظ.');
            const modals=dialogs();
            if(modals.length){
              check(modals.length===1,'ظهرت أكثر من نافذة بعد الحفظ.');
              if(!modalConfirmed){
                const current=inspect(assessmentColumn,true);
                assertStaged(live,current,guard,changed);
                const confirm=confirmControl(modals[0]);
                stop();modalConfirmed=true;
                code('IMPORT_SAVE_CONFIRM');
                realClick.call(confirm);
              }else confirmControl(modals[0]); // Never click a confirmation twice.
              ackHits=0;continue;
            }
            let current=null;
            try{current=inspect(assessmentColumn,true);}catch(_){}
            if(current){
              check(bookKey(current.book)===job.key&&selectionKey(current)===guard.selection&&stableMeta(job,current),
                'تغيّر سياق التقييم بعد ضغط حفظ.');
              if(equalValues(current,guard.expected))ackHits++;
              else ackHits=0;
              if(ackHits>=2)break;
            }
          }
          check(ackHits>=2,'لم تظهر القيم الصحيحة في «آخر علامة محفوظة» بعد الضغط على حفظ.');
          code('IMPORT_SAVE_ACK');
          code('IMPORT_REREAD');
          const fresh=await open(job,live.assessment);
          check(bookKey(fresh.book)===job.key&&selectionKey(fresh)===guard.selection&&stableMeta(job,fresh)&&equalValues(fresh,guard.expected),
            'لم يتأكد الحفظ من إعادة قراءة جدول EMIS؛ لن ينتقل التطبيق للتقييم التالي.');
          code('IMPORT_SAVE_CONFIRMED');
          advance();
          return {...counts(),autoVerified:true,verified:true,count:changed.length,context:job.label};
        }catch(e){
          if(!submitted&&rollback)for(const [el,value] of rollback)if(el.isConnected)valueProp.set.call(el,value);
          halted=true;
          reportCode(stage+'_FAIL',index+1,jobs.length);
          return {...counts(),fatal:true,submitted,error:openError(e),context:job?.label||''};
        }finally{busy=false;}
      },
      async verifyCurrent(){throw Error('الحفظ يُتحقّق منه تلقائيًا بعد كل تقييم.');}};
  }
  globalThis.SmartEmisImport=Object.freeze({prepare,prepareAll});
})();
