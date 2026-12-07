(()=>{
  const TEMPLATE='templates/attendence.xlsx';
  const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const RELNS='http://schemas.openxmlformats.org/package/2006/relationships';
  const DOCREL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const CTNS='http://schemas.openxmlformats.org/package/2006/content-types';
  const safeFile=(s='')=>String(s||'Smart EMIS').replace(/[\\/:*?"<>|]+/g,'-').replace(/\s+/g,' ').trim().slice(0,120);
  const safeSheet=(s='')=>String(s||'Sheet').replace(/[\\\/?*\[\]:]+/g,'-').replace(/\s+/g,' ').trim().slice(0,31)||'Sheet';
  function cellColumnIndex(ref=''){const letters=(String(ref).match(/[A-Z]+/i)||[''])[0].toUpperCase();let n=0;for(const ch of letters)n=n*26+(ch.charCodeAt(0)-64);return n;}
  function colLetters(n){let s='';while(n>0){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26)}return s;}
  function ensureCell(doc,rowNum,ref){const sheetData=doc.getElementsByTagNameNS(NS,'sheetData')[0];let row=[...doc.getElementsByTagNameNS(NS,'row')].find(r=>r.getAttribute('r')===String(rowNum));if(!row){row=doc.createElementNS(NS,'row');row.setAttribute('r',String(rowNum));sheetData.appendChild(row)}let cell=[...row.getElementsByTagNameNS(NS,'c')].find(c=>c.getAttribute('r')===ref);if(!cell){cell=doc.createElementNS(NS,'c');cell.setAttribute('r',ref);const target=cellColumnIndex(ref);const before=[...row.getElementsByTagNameNS(NS,'c')].find(c=>cellColumnIndex(c.getAttribute('r'))>target);if(before)row.insertBefore(cell,before);else row.appendChild(cell)}return cell;}
  function clearCell(cell){while(cell.firstChild)cell.removeChild(cell.firstChild);cell.removeAttribute('t');}
  function setText(doc,cell,value){clearCell(cell);cell.setAttribute('t','inlineStr');const is=doc.createElementNS(NS,'is'),t=doc.createElementNS(NS,'t');t.textContent=String(value??'');is.appendChild(t);cell.appendChild(is);}
  function setNumber(doc,cell,value){clearCell(cell);const v=doc.createElementNS(NS,'v');v.textContent=String(value);cell.appendChild(v);}
  function setBlank(cell){clearCell(cell);}
  function cleanGrade(v=''){return String(v||'').replace(/^الصف\s*/,'').trim();}
  function validContextText(v=''){const s=String(v||'').trim();return s&&!/^(الصف الحالي|الشعبة الحالية|الحالي)$/i.test(s);}
  function uniqueSheetName(book,used){
    const grade=cleanGrade(book.grade),section=String(book.section||'').trim();
    if(!validContextText(grade)||!validContextText(section))throw new Error('تعذر تحديد الصف أو الشعبة الحقيقيين قبل إنشاء ورقة الغياب.');
    const monthTag=book.month?`${book.year||''}-${String(book.month).padStart(2,'0')}`:'';
    const base=safeSheet(`${grade} ${section}${monthTag?` - ${monthTag}`:''}`);
    let name=base,n=2;while(used.has(name.toLowerCase())){const suffix=`-${n++}`;name=safeSheet(base.slice(0,31-suffix.length)+suffix)}used.add(name.toLowerCase());return name;
  }
  function daysInMonth(year,month){return new Date(Number(year),Number(month),0).getDate();}
  function isWeekend(year,month,day){const dow=new Date(Number(year),Number(month)-1,Number(day)).getDay();return dow===5||dow===6;}
  function ensureHiddenIdColumn(doc){
    let cols=doc.getElementsByTagNameNS(NS,'cols')[0];
    if(!cols){cols=doc.createElementNS(NS,'cols');const sheetData=doc.getElementsByTagNameNS(NS,'sheetData')[0];sheetData.parentNode.insertBefore(cols,sheetData);}
    const existing=[...cols.getElementsByTagNameNS(NS,'col')].find(c=>Number(c.getAttribute('min'))<=37&&Number(c.getAttribute('max'))>=37);
    if(existing){existing.setAttribute('hidden','1');existing.setAttribute('width','2');existing.setAttribute('customWidth','1');return;}
    const idCol=doc.createElementNS(NS,'col');idCol.setAttribute('min','37');idCol.setAttribute('max','37');idCol.setAttribute('hidden','1');idCol.setAttribute('width','2');idCol.setAttribute('customWidth','1');cols.appendChild(idCol);
  }
  function fillSheet(baseXml,book,meta,isFirst){
    const doc=new DOMParser().parseFromString(baseXml,'application/xml');
    if(doc.getElementsByTagName('parsererror')[0])throw new Error('تعذر قراءة قالب دفتر الحضور والغياب.');
    const view=doc.getElementsByTagNameNS(NS,'sheetView')[0];
    if(view){view.setAttribute('rightToLeft','1');if(isFirst)view.setAttribute('tabSelected','1');else view.removeAttribute('tabSelected');}

    // القالب المستقر: B1 المعلم، J1 قيمة الصف والشعبة فقط، Q1 السنة، S1 الشهر.
    // لا نعرض عنوان «الصف/الشعبة» لتوفير مساحة ووضوح أكبر.
    const grade=cleanGrade(String(book.grade||'').trim()),section=String(book.section||'').replace(/^الشعبة\s*/,'').trim();
    if(!validContextText(grade)||!validContextText(section))throw new Error('تعذر تحديد الصف أو الشعبة الحقيقيين قبل إنشاء الترويسة.');
    setText(doc,ensureCell(doc,1,'B1'),meta.teacherName||'');
    setBlank(ensureCell(doc,1,'I1'));
    setText(doc,ensureCell(doc,1,'J1'),`${grade} - ${section}`);
    const sheetYear=Number(book.year)||Number(meta.year)||new Date().getFullYear();
    const sheetMonth=Number(book.month)||Number(meta.month)||1;
    if(meta.account)setText(doc,ensureCell(doc,54,'AK54'),meta.account);
    if(meta.binding)setText(doc,ensureCell(doc,3,'AK3'),meta.binding);
    setText(doc,ensureCell(doc,1,'AK1'),JSON.stringify([book.grade,book.section,book.period,book.academicYear]));
    setNumber(doc,ensureCell(doc,1,'Q1'),sheetYear);
    setNumber(doc,ensureCell(doc,1,'S1'),sheetMonth);
    // دليل الرموز المعتمد: الحضور فارغ، 1 غياب مبرر، 2 غياب غير مبرر.
    setText(doc,ensureCell(doc,4,'AJ4'),'حاضر — يُترك فارغًا');
    setNumber(doc,ensureCell(doc,5,'AI5'),1);setText(doc,ensureCell(doc,5,'AJ5'),'غياب مبرر');
    setNumber(doc,ensureCell(doc,6,'AI6'),2);setText(doc,ensureCell(doc,6,'AJ6'),'غياب غير مبرر');
    setText(doc,ensureCell(doc,8,'AI8'),'تنبيه');
    setText(doc,ensureCell(doc,9,'AI9'),'الخانة الفارغة = حاضر. اكتب 1 للغياب المبرر و2 للغياب غير المبرر. لا تدخل أي علامة في العطل الرسمية أو أيام الجمعة والسبت.');

    const students=[...(book.students||[])].sort((a,b)=>(Number(a.no)||999)-(Number(b.no)||999));
    if(students.length>50)throw new Error(`${book.grade} / ${book.section}: عدد الطلاب ${students.length} يتجاوز سعة قالب الغياب 50`);

    // صفوف الطلاب 4..53، الأيام C..AG، إجمالي الغياب AH، Student_ID مخفي في AK.
    for(let r=4;r<=53;r++){
      setBlank(ensureCell(doc,r,`A${r}`));
      setBlank(ensureCell(doc,r,`B${r}`));
      for(let d=1;d<=31;d++)setBlank(ensureCell(doc,r,`${colLetters(2+d)}${r}`));
      setBlank(ensureCell(doc,r,`AK${r}`));
      const row=[...doc.getElementsByTagNameNS(NS,'row')].find(x=>x.getAttribute('r')===String(r));if(row)row.removeAttribute('hidden');
    }
    setText(doc,ensureCell(doc,2,'AK2'),'Student_ID');

    const maxDay=daysInMonth(sheetYear,sheetMonth);
    const holidays=new Set((book.holidays||[]).filter(d=>Number.isInteger(d)&&d>=1&&d<=maxDay));
    for(const day of holidays)setText(doc,ensureCell(doc,2,colLetters(2+day)+'2'),'عطلة رسمية');
    for(let i=0;i<students.length;i++){
      const r=4+i,st=students[i];
      setNumber(doc,ensureCell(doc,r,`A${r}`),i+1);
      setText(doc,ensureCell(doc,r,`B${r}`),st.name||'');
      setText(doc,ensureCell(doc,r,`AK${r}`),st.studentId||'');
      for(let d=1;d<=31;d++){
        if(d>maxDay||holidays.has(d)||isWeekend(sheetYear,sheetMonth,d))continue;
        const value=st.days?.[String(d)] ?? st.days?.[d];
        // نكتب حالة مؤكدة فقط. الخانة الفارغة لا تغيّر أي سجل.
        if(value===1||value===2)setNumber(doc,ensureCell(doc,r,`${colLetters(2+d)}${r}`),Number(value));
      }
    }

    const firstUnused=4+students.length;
    for(let r=firstUnused;r<=53;r++){
      const row=[...doc.getElementsByTagNameNS(NS,'row')].find(x=>x.getAttribute('r')===String(r));
      if(row)row.setAttribute('hidden','1');
    }

    const validations=doc.getElementsByTagNameNS(NS,'dataValidations')[0];
    for(const rule of [...validations.children]){
      if(['C4:AG53','C4:C53'].includes(rule.getAttribute('sqref')))rule.remove();
    }
    const ranges=[];
    for(let d=1;d<=maxDay;d++){
      if(holidays.has(d)||isWeekend(sheetYear,sheetMonth,d))continue;
      const col=colLetters(2+d);
      // Only offer the list where the student's day was actually read.
      for(let i=0;i<students.length;i++){
        if(Object.prototype.hasOwnProperty.call(students[i].days||{},d))ranges.push(col+(4+i));
      }
    }
    if(ranges.length){
      const rule=doc.createElementNS(NS,'dataValidation');
      for(const [key,value] of Object.entries({type:'list',allowBlank:'1',showDropDown:'0',showInputMessage:'1',showErrorMessage:'1',errorStyle:'stop',prompt:'1 غياب بعذر، 2 غياب بدون عذر',error:'اختر 1 أو 2، أو اترك الخلية فارغة.',sqref:ranges.join(' ')}))rule.setAttribute(key,value);
      const formula=doc.createElementNS(NS,'formula1');
      formula.textContent='"1,2"';
      rule.appendChild(formula);
      validations.appendChild(rule);
    }
    validations.setAttribute('count',String(validations.children.length));
    ensureHiddenIdColumn(doc);

    const dimension=doc.getElementsByTagNameNS(NS,'dimension')[0];if(dimension)dimension.setAttribute('ref','A1:AK54');
    for(const row of [...doc.getElementsByTagNameNS(NS,'row')])row.setAttribute('spans','1:37');
    return new XMLSerializer().serializeToString(doc);
  }
  function resetPrintDefinedNames(wbDoc,sheetNames){
    let defined=wbDoc.getElementsByTagNameNS(NS,'definedNames')[0];
    if(!defined){defined=wbDoc.createElementNS(NS,'definedNames');const calc=wbDoc.getElementsByTagNameNS(NS,'calcPr')[0];if(calc)wbDoc.documentElement.insertBefore(defined,calc);else wbDoc.documentElement.appendChild(defined);}
    for(const dn of [...defined.getElementsByTagNameNS(NS,'definedName')]){
      const name=dn.getAttribute('name')||'';
      if(name==='_xlnm.Print_Area'||name==='_xlnm.Print_Titles')dn.remove();
    }
    sheetNames.forEach((name,i)=>{
      const q=`'${String(name).replace(/'/g,"''")}'`;
      const area=wbDoc.createElementNS(NS,'definedName');area.setAttribute('name','_xlnm.Print_Area');area.setAttribute('localSheetId',String(i));area.textContent=`${q}!$A$1:$AH$54`;defined.appendChild(area);
      const titles=wbDoc.createElementNS(NS,'definedName');titles.setAttribute('name','_xlnm.Print_Titles');titles.setAttribute('localSheetId',String(i));titles.textContent=`${q}!$1:$3`;defined.appendChild(titles);
    });
    let calc=wbDoc.getElementsByTagNameNS(NS,'calcPr')[0];
    if(!calc){calc=wbDoc.createElementNS(NS,'calcPr');wbDoc.documentElement.appendChild(calc);}
    calc.setAttribute('calcMode','auto');calc.setAttribute('fullCalcOnLoad','1');calc.setAttribute('forceFullCalc','1');
  }
  async function exportAttendanceWorkbook(data,template,onProgress){
    const books=data?.books||[];if(!books.length)throw new Error('لا توجد بيانات غياب صالحة للتصدير.');
    const meta={account:data.account||'',binding:data.binding||'',teacherName:data.teacherName||'',year:Number(data.year)||new Date().getFullYear(),month:Number(data.month)||1,scope:data.scope||'month',periodLabel:data.periodLabel||'',academicYear:data.academicYear||'',startDate:data.startDate||'',endDate:data.endDate||''};
    const zip=await JSZip.loadAsync(template),basePath='xl/worksheets/sheet1.xml',baseXml=await zip.file(basePath).async('string');
    const parser=new DOMParser(),ser=new XMLSerializer();
    const wbDoc=parser.parseFromString(await zip.file('xl/workbook.xml').async('string'),'application/xml');
    const relDoc=parser.parseFromString(await zip.file('xl/_rels/workbook.xml.rels').async('string'),'application/xml');
    const ctDoc=parser.parseFromString(await zip.file('[Content_Types].xml').async('string'),'application/xml');
    const sheets=wbDoc.getElementsByTagNameNS(NS,'sheets')[0];while(sheets.firstChild)sheets.removeChild(sheets.firstChild);
    [...relDoc.getElementsByTagNameNS(RELNS,'Relationship')].filter(x=>(x.getAttribute('Type')||'').endsWith('/worksheet')).forEach(x=>x.remove());
    [...ctDoc.getElementsByTagNameNS(CTNS,'Override')].filter(x=>(x.getAttribute('PartName')||'').startsWith('/xl/worksheets/sheet')).forEach(x=>x.remove());
    for(const n of Object.keys(zip.files))if(/^xl\/worksheets\/sheet\d+\.xml$/.test(n)&&n!==basePath)zip.remove(n);
    const used=new Set(),sheetNames=[];
    for(let i=0;i<books.length;i++){
      const book=books[i],num=i+1,name=uniqueSheetName(book,used),rid=`rIdAttendance${num}`,path=`xl/worksheets/sheet${num}.xml`;
      sheetNames.push(name);onProgress?.(i,books.length,book,name);zip.file(path,fillSheet(baseXml,book,meta,i===0));
      const sheet=wbDoc.createElementNS(NS,'sheet');sheet.setAttribute('name',name);sheet.setAttribute('sheetId',String(num));sheet.setAttributeNS(DOCREL,'r:id',rid);sheets.appendChild(sheet);
      const rel=relDoc.createElementNS(RELNS,'Relationship');rel.setAttribute('Id',rid);rel.setAttribute('Type','http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet');rel.setAttribute('Target',`worksheets/sheet${num}.xml`);relDoc.documentElement.appendChild(rel);
      const ov=ctDoc.createElementNS(CTNS,'Override');ov.setAttribute('PartName',`/xl/worksheets/sheet${num}.xml`);ov.setAttribute('ContentType','application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml');ctDoc.documentElement.appendChild(ov);
    }
    resetPrintDefinedNames(wbDoc,sheetNames);
    zip.file('xl/workbook.xml',ser.serializeToString(wbDoc));zip.file('xl/_rels/workbook.xml.rels',ser.serializeToString(relDoc));zip.file('[Content_Types].xml',ser.serializeToString(ctDoc));
    const bytes=await zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
    const periodName=meta.scope==='semester1'?`الفصل الأول ${safeFile(meta.academicYear||meta.periodLabel||'')}`:`${String(meta.month).padStart(2,'0')}-${meta.year}`;
    const stamp=new Date().toISOString().replace(/[-:]/g,'').replace('T','-').slice(0,15);
    const filename=`دفتر الحضور والغياب - ${safeFile(meta.teacherName||'المعلم')} - ${periodName} - ${stamp}.xlsx`;
    return {filename,bytes};
  }
  globalThis.SmartEmisAttendanceExcel={exportAttendanceWorkbook};
})();
