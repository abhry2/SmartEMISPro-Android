// Smart EMIS Pro — user's approved-for-integration edited gradebook template.
// Intentionally changes ONLY workbook export; collection and upload engines remain those of v1.7.6.
(()=>{
  const TEMPLATE='templates/mark.xlsx';
  const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const RELNS='http://schemas.openxmlformats.org/package/2006/relationships';
  const DOCREL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const CTNS='http://schemas.openxmlformats.org/package/2006/content-types';
  const EXTREL='http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet';
  const normalize=(s='')=>String(s??'').normalize('NFKD').replace(/[\u064B-\u065F\u0670]/g,'').replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/\s+/g,'').trim();
  const safeFile=(s='')=>String(s||'Smart EMIS').replace(/[\\/:*?"<>|]+/g,'-').replace(/\s+/g,' ').trim().slice(0,120);
  const safeSheet=(s='')=>String(s||'Sheet').replace(/[\\\/?*\[\]:]+/g,'-').replace(/\s+/g,' ').trim().slice(0,31)||'Sheet';
  function assessmentColumn(name=''){
    const n=normalize(name).replace(/[٠-٩]/g,ch=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)))
      .replace(/[۰-۹]/g,ch=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)));
    const sem1=/الفصل(?:الدراسي)?(?:الاول|1)|ف1/g,sem2=/الفصل(?:الدراسي)?(?:الثاني|2)|ف2/g;
    const firstSemester=Boolean(n.match(sem1)),secondSemester=Boolean(n.match(sem2));
    if(firstSemester===secondSemester)return null;
    const exam=n.replace(sem1,'').replace(sem2,'');
    if(/النهائي|النهاي|نهائي|نهاي/.test(exam))return firstSemester?'E':'I';
    const first=/الاول|اولي|اول/.test(exam),second=/الثاني|ثاني/.test(exam);
    if(first===second)return null;
    return firstSemester?(first?'C':'D'):(first?'G':'H');
  }
  // Preserve original wording and formatting, replace only the number in the header.
  function updatedLimitTitle(cell,max){
    const before=cell.textContent||'';
    // textContent of template cell is its inlineStr text (not cached formula).
    const safe=String(before).trim().replace(/\s*\(\s*\d+(?:\.\d+)?\s*\)\s*$/u,'');
    return max===null?safe:`${safe} (${max})`;
  }
  function addDynamicGradeValidation(doc,maxima,dxfId){
    const root=doc.documentElement;
    const old=[...root.getElementsByTagNameNS(NS,'dataValidations')];
    // v1.9.0 has none; remove only grades validations to keep output unambiguous.
    old.forEach(n=>n.parentNode.removeChild(n));
    const all=doc.createElementNS(NS,'dataValidations');let count=0;
    const cf=[];
    const maxCells={C:'$M$4',D:'$M$5',E:'$M$6',G:'$M$7',H:'$M$8',I:'$M$9'};
    const later=['hyperlinks','printOptions','pageMargins','pageSetup','headerFooter','rowBreaks','colBreaks','drawing','legacyDrawing','extLst'];
    for(const col of ['C','D','E','G','H','I']){
      const max=maxima[col];if(!Number.isFinite(max)||max<=0)continue;
      const node=doc.createElementNS(NS,'dataValidation');
      for(const [k,v] of Object.entries({type:'decimal',operator:'between',allowBlank:'1',showErrorMessage:'1',showInputMessage:'1',promptTitle:'حد العلامة',prompt:`المسموح من 0 إلى ${max}`,errorStyle:'stop',errorTitle:'العلامة خارج الحد الأعلى',error:`الحد الأعلى لهذا التقييم ${max}`,sqref:`${col}3:${col}52`})) node.setAttribute(k,v);
      for(const [tag,value] of [['formula1','0'],['formula2',String(max)]]){const x=doc.createElementNS(NS,tag);x.textContent=value;node.appendChild(x)}
      all.appendChild(node);count++;
      const formatting=doc.createElementNS(NS,'conditionalFormatting');
      formatting.setAttribute('sqref',`${col}3:${col}52`);
      const rule=doc.createElementNS(NS,'cfRule');
      for(const [k,v] of Object.entries({type:'expression',dxfId:String(dxfId),priority:String(count)}))rule.setAttribute(k,v);
      const formula=doc.createElementNS(NS,'formula');
      formula.textContent=`IF(ISBLANK(${col}3),FALSE,IF(ISNUMBER(${col}3),OR(${col}3<0,${col}3>${maxCells[col]}),TRUE))`;
      rule.appendChild(formula);formatting.appendChild(rule);cf.push(formatting);
    }
    if(count){
      all.setAttribute('count',String(count));
      const before=[...root.children].find(n=>later.includes(n.localName))||null;
      for(const formatting of cf)root.insertBefore(formatting,before);
      root.insertBefore(all,before);
    }
  }
  async function addInvalidMarkStyle(zip,parser,serializer){
    const path='xl/styles.xml',styles=parser.parseFromString(await zip.file(path).async('string'),'application/xml');
    const dxfs=styles.getElementsByTagNameNS(NS,'dxfs')[0];
    if(!dxfs)throw new Error('تنسيقات الحدود غير موجودة في القالب.');
    const index=dxfs.children.length;
    const dxf=styles.createElementNS(NS,'dxf'),font=styles.createElementNS(NS,'font');
    const color=styles.createElementNS(NS,'color');
    color.setAttribute('rgb','FF9C0006');font.appendChild(color);dxf.appendChild(font);
    const fill=styles.createElementNS(NS,'fill'),pattern=styles.createElementNS(NS,'patternFill');
    pattern.setAttribute('patternType','solid');
    for(const tag of ['fgColor','bgColor']){
      const node=styles.createElementNS(NS,tag);node.setAttribute('rgb','FFFFC7CE');pattern.appendChild(node);
    }
    fill.appendChild(pattern);dxf.appendChild(fill);
    dxfs.appendChild(dxf);dxfs.setAttribute('count',String(index+1));
    zip.file(path,serializer.serializeToString(styles));
    return index;
  }
  function cellColumnIndex(ref=''){
    const letters=String(ref).match(/^[A-Z]+/i)?.[0]?.toUpperCase()||'';
    let n=0;for(const ch of letters)n=n*26+(ch.charCodeAt(0)-64);return n;
  }
  function ensureCell(doc,rowNum,ref){
    const sheetData=doc.getElementsByTagNameNS(NS,'sheetData')[0];
    let row=[...sheetData.getElementsByTagNameNS(NS,'row')].find(r=>r.getAttribute('r')===String(rowNum));
    if(!row){
      row=doc.createElementNS(NS,'row');row.setAttribute('r',String(rowNum));
      const before=[...sheetData.getElementsByTagNameNS(NS,'row')].find(r=>Number(r.getAttribute('r'))>rowNum);
      if(before)sheetData.insertBefore(row,before);else sheetData.appendChild(row);
    }
    let cell=[...row.getElementsByTagNameNS(NS,'c')].find(c=>c.getAttribute('r')===ref);
    if(!cell){
      cell=doc.createElementNS(NS,'c');cell.setAttribute('r',ref);
      const index=cellColumnIndex(ref),before=[...row.getElementsByTagNameNS(NS,'c')].find(c=>cellColumnIndex(c.getAttribute('r'))>index);
      if(before)row.insertBefore(cell,before);else row.appendChild(cell);
    }
    return cell;
  }
  function clearCell(cell){while(cell.firstChild)cell.removeChild(cell.firstChild);cell.removeAttribute('t')}
  function setText(doc,cell,value){
    clearCell(cell);cell.setAttribute('t','inlineStr');
    const is=doc.createElementNS(NS,'is'),t=doc.createElementNS(NS,'t');t.textContent=String(value??'');is.appendChild(t);cell.appendChild(is);
  }
  function setNumber(doc,cell,value){clearCell(cell);const v=doc.createElementNS(NS,'v');v.textContent=String(value);cell.appendChild(v)}
  // Keep the editable Excel formula and its correctly typed cached result for read-only mobile viewers.
  function setFormula(doc,cell,formula,cached){
    clearCell(cell);
    const f=doc.createElementNS(NS,'f'),v=doc.createElementNS(NS,'v');
    f.textContent=formula;
    if(cached===null)cell.setAttribute('t','str');
    else if(!Number.isFinite(cached))throw new Error('ناتج حسابي غير صالح.');
    else v.textContent=String(cached);
    cell.appendChild(f);cell.appendChild(v);
  }
  function setBlank(cell){clearCell(cell)}
  function numericGrade(v){if(v==null)return null;const s=String(v).trim().replace(',','.');if(!s)return null;const n=Number(s);return Number.isFinite(n)?n:null}
  function uniqueSheetName(book,used){
    const grade=String(book.grade||'').replace(/^الصف\s*/,'').trim();
    const base=safeSheet(`${grade}-${book.section||''}-${book.subject||''}`);let name=base,n=2;
    while(used.has(name.toLowerCase())){const suffix=`-${n++}`;name=safeSheet(base.slice(0,31-suffix.length)+suffix)}used.add(name.toLowerCase());return name;
  }
  function setSheetSelected(xml,selected){const v=xml.getElementsByTagNameNS(NS,'sheetView')[0];if(v){if(selected)v.setAttribute('tabSelected','1');else v.removeAttribute('tabSelected')}}
  function setPrintSetup(doc,onePage=false){
    const root=doc.documentElement;
    let pr=doc.getElementsByTagNameNS(NS,'sheetPr')[0];
    if(!pr){pr=doc.createElementNS(NS,'sheetPr');root.insertBefore(pr,root.firstChild)}
    let pp=pr.getElementsByTagNameNS(NS,'pageSetUpPr')[0];
    if(!pp){pp=doc.createElementNS(NS,'pageSetUpPr');pr.appendChild(pp)}
    pp.setAttribute('fitToPage','1');
    let setup=doc.getElementsByTagNameNS(NS,'pageSetup')[0];
    if(!setup){setup=doc.createElementNS(NS,'pageSetup');const footer=doc.getElementsByTagNameNS(NS,'headerFooter')[0];if(footer)root.insertBefore(setup,footer);else root.appendChild(setup)}
    setup.setAttribute('paperSize','9');setup.setAttribute('orientation','portrait');setup.setAttribute('fitToWidth','1');setup.setAttribute('fitToHeight',onePage?'1':'0');setup.removeAttribute('scale');setup.removeAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
    let margins=doc.getElementsByTagNameNS(NS,'pageMargins')[0];
    if(margins){margins.setAttribute('left',onePage?'0.30':'0.18');margins.setAttribute('right',onePage?'0.30':'0.18');margins.setAttribute('top',onePage?'0.32':'0.26');margins.setAttribute('bottom',onePage?'0.32':'0.26')}
  }
  function hideTechnicalColumns(doc){
    let cols=doc.getElementsByTagNameNS(NS,'cols')[0];
    if(!cols){cols=doc.createElementNS(NS,'cols');const data=doc.getElementsByTagNameNS(NS,'sheetData')[0];data.parentNode.insertBefore(cols,data)}
    // The edited template ends in K. L=Student_ID, M:P=upload identity.
    const existing=[...cols.getElementsByTagNameNS(NS,'col')];
    for(const r of existing){if(Number(r.getAttribute('min'))>=12)cols.removeChild(r)}
    for(const [lo,hi] of [[12,12],[13,16]]){
      const c=doc.createElementNS(NS,'col');c.setAttribute('min',String(lo));c.setAttribute('max',String(hi));
      c.setAttribute('hidden','1');c.setAttribute('width','3');c.setAttribute('customWidth','1');cols.appendChild(c);
    }
  }
  function fillGradeSheet(baseXml,book,meta,dxfId){
    const doc=new DOMParser().parseFromString(baseXml,'application/xml');
    if(doc.getElementsByTagName('parsererror').length)throw new Error('تعذر قراءة قالب دفتر العلامات المعدل.');
    setSheetSelected(doc,false);
    // Preserve all header merges, visual styles and descriptions supplied by the user.
    setText(doc,ensureCell(doc,1,'B1'),`اسم المعلم: ${meta.teacherName||''}`);
    setText(doc,ensureCell(doc,1,'C1'),`السنة الدراسية: ${meta.academicYear||''}`);
    setText(doc,ensureCell(doc,1,'F1'),`الصف والشعبة: ${book.grade||''} - ${book.section||''}`);
    setText(doc,ensureCell(doc,1,'H1'),`المادة: ${book.subject||''}`);
    // Hidden metadata retains upload compatibility without changing the user's header.
    setText(doc,ensureCell(doc,1,'M1'),'SMART_EMIS_GRADEBOOK_V2');
    setText(doc,ensureCell(doc,1,'N1'),book.grade||'');
    setText(doc,ensureCell(doc,1,'O1'),book.section||'');
    setText(doc,ensureCell(doc,1,'P1'),book.subject||'');
    setText(doc,ensureCell(doc,2,'L2'),'Student_ID');
    setText(doc,ensureCell(doc,2,'M2'),meta.academicYear||'');
    setText(doc,ensureCell(doc,2,'N2'),meta.teacherName||'');
    setText(doc,ensureCell(doc,2,'O2'),book.school||meta.schoolName||'');
    hideTechnicalColumns(doc);
    const results=Object.fromEntries(['C','D','E','F','G','H','I','J','K'].map(col=>[col,[]]));
    const students=[...(book.students||[])].sort((a,b)=>{const an=Number(a.no),bn=Number(b.no);return Number.isFinite(an)&&Number.isFinite(bn)?an-bn:0});
    if(students.length>50)throw new Error(`${book.grade} / ${book.section} / ${book.subject}: عدد الطلاب ${students.length} يتجاوز سعة القالب (50)`);
    for(let r=3;r<=52;r++)for(const col of ['B','C','D','E','F','G','H','I','J','K','L'])setBlank(ensureCell(doc,r,`${col}${r}`));
    const map={};for(const a of book.assessments||[]){const col=assessmentColumn(a);if(col)map[col]=a}
    const maxima={};
    for(const col of ['C','D','E','G','H','I']){
      const value=book.assessmentMaxMarks?.[map[col]];
      maxima[col]=Number.isFinite(value)&&value>0?value:null;
    }
    const sumIfComplete=cols=>cols.every(c=>maxima[c]!==null)?cols.reduce((n,c)=>n+maxima[c],0):null;
    const sumFirst=sumIfComplete(['C','D','E']),sumSecond=sumIfComplete(['G','H','I']);
    const sumBoth=sumFirst!==null&&sumSecond!==null?sumFirst+sumSecond:null;
    const columnMaxima={...maxima,F:sumFirst,J:sumSecond,K:sumBoth};
    const maxCell={C:'M4',D:'M5',E:'M6',G:'M7',H:'M8',I:'M9',F:'M10',J:'M11',K:'M12'};
    for(const [col,ref] of Object.entries(maxCell)){
      const v=columnMaxima[col];
      if(v===null)setBlank(ensureCell(doc,Number(ref.slice(1)),ref));
      else setNumber(doc,ensureCell(doc,Number(ref.slice(1)),ref),v);
      const h=ensureCell(doc,2,`${col}2`);
      if(map[col]) {
        const row=Number(ref.slice(1));
        setText(doc,ensureCell(doc,row,`N${row}`),map[col]);
      }
      setText(doc,h,updatedLimitTitle(h,v));
    }
    setText(doc,ensureCell(doc,3,'M3'),JSON.stringify(maxima));
    addDynamicGradeValidation(doc,maxima,dxfId);
    for(let i=0;i<students.length;i++){
      const st=students[i],r=i+3;
      setText(doc,ensureCell(doc,r,`B${r}`),st.name||'');
      setText(doc,ensureCell(doc,r,`L${r}`),st.studentId||'');
      const values={};
      for(const col of ['C','D','E','G','H','I']){
        const a=map[col],n=numericGrade(a?st.marks?.[a]?.grade:null);
        values[col]=n;
        if(n!==null){
          results[col].push(n);
          if(!Number.isFinite(n)||n<0||(maxima[col]!==null&&n>maxima[col])) throw new Error(`علامة غير صالحة من EMIS: ${book.grade} / ${book.section} / ${book.subject} / ${a}: ${n} (الحد ${maxima[col]??'غير معروف'})`);
          setNumber(doc,ensureCell(doc,r,`${col}${r}`),n);
        }
      }
      const totalIfComplete=cols=>cols.every(c=>values[c]!==null)?cols.reduce((n,c)=>n+values[c],0):null;
      values.F=totalIfComplete(['C','D','E']);
      values.J=totalIfComplete(['G','H','I']);
      values.K=totalIfComplete(['F','J']);
      for(const col of ['F','J','K'])if(values[col]!==null)results[col].push(values[col]);
      setFormula(doc,ensureCell(doc,r,`F${r}`),`IF(COUNT(C${r}:E${r})=3,SUM(C${r}:E${r}),"")`,values.F);
      setFormula(doc,ensureCell(doc,r,`J${r}`),`IF(COUNT(G${r}:I${r})=3,SUM(G${r}:I${r}),"")`,values.J);
      setFormula(doc,ensureCell(doc,r,`K${r}`),`IF(COUNT(F${r},J${r})=2,SUM(F${r},J${r}),"")`,values.K);
    }
    const firstUnused=students.length+3;
    for(const row of [...doc.getElementsByTagNameNS(NS,'row')]){
      const r=Number(row.getAttribute('r'));
      if(r>=3&&r<=52){if(r>=firstUnused)row.setAttribute('hidden','1');else row.removeAttribute('hidden')}
    }
    // Undo shared formula chains from the user's template for deterministic copying.
    for(const col of ['C','D','E','F','G','H','I','J','K']){
      const maximumCell=maxCell[col],max=columnMaxima[col],grades=results[col];
      const count=grades.length,total=grades.reduce((sum,n)=>sum+n,0);
      const avg=count?Math.round((total/count+1e-12)*10)/10:null;
      const pass=count&&max!==null?grades.filter(n=>n>=max/2).length/count:null;
      const range=`${col}3:${col}52`;
      setFormula(doc,ensureCell(doc,54,`${col}54`),`IF(COUNT(${range})=0,"",SUM(${range}))`,count?total:null);
      setFormula(doc,ensureCell(doc,55,`${col}55`),`IF(COUNT(${range})=0,"",ROUND(AVERAGE(${range}),1))`,avg);
      setFormula(doc,ensureCell(doc,56,`${col}56`),`IF(COUNT(${range})=0,"",COUNT(${range}))`,count||null);
      setFormula(doc,ensureCell(doc,57,`${col}57`),`IF(OR(COUNT(${range})=0,NOT(ISNUMBER(${maximumCell}))),"",COUNTIF(${range},">="&(${maximumCell}/2))/COUNT(${range}))`,pass);
    }
    const dimension=doc.getElementsByTagNameNS(NS,'dimension')[0];if(dimension)dimension.setAttribute('ref','A1:P57');
    for(const row of [...doc.getElementsByTagNameNS(NS,'row')])row.setAttribute('spans','1:16');
    setPrintSetup(doc);
    return new XMLSerializer().serializeToString(doc);
  }
  // Reflow the user's cover index automatically. Unused index rows remain hidden;
  // for >20 entries the rows extend while the existing cover note moves below them.
  // The cover *always* prints on exactly one portrait A4 page.
  function fillCover(baseXml,books,meta){
    const doc=new DOMParser().parseFromString(baseXml,'application/xml');
    if(doc.getElementsByTagName('parsererror').length)throw new Error('تعذر قراءة غلاف دفتر العلامات المعدل.');
    setSheetSelected(doc,true);
    setText(doc,ensureCell(doc,7,'D7'),meta.teacherName||'—');
    setText(doc,ensureCell(doc,9,'D9'),meta.academicYear||'—');
    setText(doc,ensureCell(doc,11,'D11'),meta.schoolName||books.find(b=>b.school)?.school||'—');
    const sd=doc.getElementsByTagNameNS(NS,'sheetData')[0],root=doc.documentElement;
    const rows=[...sd.getElementsByTagNameNS(NS,'row')];
    const noteRow=rows.find(r=>r.getAttribute('r')==='36');
    const sampleRow=rows.find(r=>r.getAttribute('r')==='35');
    if(!noteRow||!sampleRow)throw new Error('قالب الغلاف يتطلب صف الملاحظة 36 وصف الفهرس 35.');
    // First prepare up to twenty existing index rows.
    for(let i=0;i<20;i++){
      const r=16+i,book=books[i],row=rows.find(x=>x.getAttribute('r')===String(r));
      if(!row)throw new Error(`صف الفهرس ${r} مفقود من الغلاف`);
      if(book){row.removeAttribute('hidden')}
      else row.setAttribute('hidden','1');
      for(const col of ['A','B','F']){
        const cell=ensureCell(doc,r,`${col}${r}`);
        if(!book)setBlank(cell);
        else if(col==='A')setNumber(doc,cell,i+1);
        else setText(doc,cell,col==='B'?`${book.grade||''} - ${book.section||''}`:(book.subject||''));
      }
    }
    const n=books.length;
    let noteIndex=36;
    if(n>20){
      // Move the note below the last real index entry; insert cloned styled rows.
      noteIndex=16+n;
      sd.removeChild(noteRow);
      const merges=doc.getElementsByTagNameNS(NS,'mergeCells')[0];
      if(!merges)throw new Error('قالب الغلاف لا يحتوي مناطق الدمج.');
      for(let i=20;i<n;i++){
        const r=16+i,book=books[i];
        const row=sampleRow.cloneNode(true);row.setAttribute('r',String(r));row.removeAttribute('hidden');
        for(const c of [...row.getElementsByTagNameNS(NS,'c')]){
          const current=c.getAttribute('r')||'';
          c.setAttribute('r',current.replace(/[0-9]+$/,String(r)));
          setBlank(c);
        }
        row.setAttribute('ht',String(Math.max(16.5,23-Math.max(0,n-20)*0.18)));
        sd.appendChild(row);
        for(const range of [`B${r}:E${r}`,`F${r}:I${r}`]){
          const m=doc.createElementNS(NS,'mergeCell');m.setAttribute('ref',range);merges.appendChild(m);
        }
        setNumber(doc,ensureCell(doc,r,`A${r}`),i+1);
        setText(doc,ensureCell(doc,r,`B${r}`),`${book.grade||''} - ${book.section||''}`);
        setText(doc,ensureCell(doc,r,`F${r}`),book.subject||'');
      }
      for(const c of [...noteRow.getElementsByTagNameNS(NS,'c')]){
        c.setAttribute('r',(c.getAttribute('r')||'').replace(/[0-9]+$/,String(noteIndex)));
      }
      noteRow.setAttribute('r',String(noteIndex));sd.appendChild(noteRow);
      for(const merge of [...merges.getElementsByTagNameNS(NS,'mergeCell')]){
        if(merge.getAttribute('ref')==='A36:K36')merge.setAttribute('ref',`A${noteIndex}:K${noteIndex}`);
      }
      merges.setAttribute('count',String(merges.getElementsByTagNameNS(NS,'mergeCell').length));
    }
    // Preserve the user's actual note text; do not replace it with a static version.
    const height=Math.max(17.5,Math.min(24,24-0.23*Math.max(0,n-8)));
    for(const row of [...sd.getElementsByTagNameNS(NS,'row')]){
      const ri=Number(row.getAttribute('r'));
      const settings={4:108,5:45,6:84,7:37,9:37,11:40,12:24,13:37,15:28};
      if(settings[ri]!=null){row.setAttribute('ht',String(settings[ri]));row.setAttribute('customHeight','1')}
      if(ri>=16&&ri<noteIndex){row.setAttribute('ht',String(height));row.setAttribute('customHeight','1')}
      if(ri===noteIndex){row.setAttribute('ht','30');row.setAttribute('customHeight','1')}
    }
    const d=doc.getElementsByTagNameNS(NS,'dimension')[0];if(d)d.setAttribute('ref',`A1:K${noteIndex}`);
    setPrintSetup(doc,true);
    return {xml:new XMLSerializer().serializeToString(doc),lastRow:noteIndex};
  }
  function addDefinedNames(doc,books,coverLastRow){
    const root=doc.documentElement;
    let def=doc.getElementsByTagNameNS(NS,'definedNames')[0];
    if(!def){def=doc.createElementNS(NS,'definedNames');const calc=doc.getElementsByTagNameNS(NS,'calcPr')[0];if(calc)root.insertBefore(def,calc);else root.appendChild(def)}
    for(const old of [...def.children])if(['_xlnm.Print_Area','_xlnm.Print_Titles'].includes(old.getAttribute('name')))def.removeChild(old);
    const make=(name,localSheetId,value)=>{const el=doc.createElementNS(NS,'definedName');el.setAttribute('name',name);el.setAttribute('localSheetId',String(localSheetId));el.textContent=value;def.appendChild(el)};
    make('_xlnm.Print_Area',0,`'الغلاف'!$A$1:$K$${coverLastRow}`);
    for(let i=0;i<books.length;i++){
      const s=books[i].name.replace(/'/g,"''"),label=`'${s}'`;
      make('_xlnm.Print_Area',i+1,`${label}!$A$1:$K$57`);
      make('_xlnm.Print_Titles',i+1,`${label}!$1:$2`);
    }
    const calc=doc.getElementsByTagNameNS(NS,'calcPr')[0];if(calc){calc.setAttribute('calcMode','auto');calc.setAttribute('fullCalcOnLoad','1');calc.setAttribute('forceFullCalc','1')}
  }
  async function updateAppProperties(zip,sheetNames){
    const path='docProps/app.xml',f=zip.file(path);if(!f)return;
    const APP='http://schemas.openxmlformats.org/officeDocument/2006/extended-properties';
    const VT='http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes';
    const doc=new DOMParser().parseFromString(await f.async('string'),'application/xml');
    if(doc.getElementsByTagName('parsererror').length)return;
    const counts=doc.getElementsByTagNameNS(APP,'HeadingPairs')[0]?.getElementsByTagNameNS(VT,'i4')[0];
    if(counts)counts.textContent=String(sheetNames.length);
    const titles=doc.getElementsByTagNameNS(APP,'TitlesOfParts')[0];
    const vec=titles?.getElementsByTagNameNS(VT,'vector')[0];
    if(vec){
      while(vec.firstChild)vec.removeChild(vec.firstChild);
      vec.setAttribute('size',String(sheetNames.length));
      for(const name of sheetNames){const item=doc.createElementNS(VT,'vt:lpstr');item.textContent=name;vec.appendChild(item)}
    }
    zip.file(path,new XMLSerializer().serializeToString(doc));
  }
  async function exportMasterWorkbook(data,templateBytes,onProgress){
    const books=data?.books||[];if(!books.length)throw new Error('لا توجد دفاتر علامات للتصدير.');
    const meta={teacherName:data.teacherName||'',academicYear:data.academicYear||'',schoolName:data.schoolName||books.find(b=>b.school)?.school||''};
    const ab=templateBytes;
    const zip=await JSZip.loadAsync(ab),parser=new DOMParser(),serializer=new XMLSerializer();
    const dxfId=await addInvalidMarkStyle(zip,parser,serializer);
    const coverPath='xl/worksheets/sheet1.xml',gradePath='xl/worksheets/sheet2.xml';
    const cover=zip.file(coverPath),grade=zip.file(gradePath);
    if(!cover||!grade)throw new Error('القالب المعدّل يجب أن يحتوي الغلاف والدفتر.');
    const coverXml=await cover.async('string'),gradeXml=await grade.async('string');
    const gradeRel=zip.file('xl/worksheets/_rels/sheet2.xml.rels');
    const gradeRelXml=gradeRel?await gradeRel.async('string'):null;
    const wbDoc=parser.parseFromString(await zip.file('xl/workbook.xml').async('string'),'application/xml');
    const relDoc=parser.parseFromString(await zip.file('xl/_rels/workbook.xml.rels').async('string'),'application/xml');
    const ctDoc=parser.parseFromString(await zip.file('[Content_Types].xml').async('string'),'application/xml');
    if([wbDoc,relDoc,ctDoc].some(d=>d.getElementsByTagName('parsererror').length))throw new Error('القالب يحتوي XML غير صالح.');
    // Retain the user's cover (sheet1) and replace only grade sheets (sheet2 onwards).
    for(const path of Object.keys(zip.files)){
      if(/^xl\/worksheets\/sheet\d+\.xml$/.test(path)&&path!==coverPath)zip.remove(path);
      if(/^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/.test(path)&&path!=='xl/worksheets/_rels/sheet1.xml.rels')zip.remove(path);
    }
    zip.remove('xl/calcChain.xml');
    for(const x of [...ctDoc.getElementsByTagNameNS(CTNS,'Override')]){
      const p=x.getAttribute('PartName')||'';
      if(/^\/xl\/worksheets\/sheet\d+\.xml$/.test(p)&&p!=='/xl/worksheets/sheet1.xml'||p==='/xl/calcChain.xml')x.remove();
    }
    const sheets=wbDoc.getElementsByTagNameNS(NS,'sheets')[0];
    const allSheets=[...sheets.getElementsByTagNameNS(NS,'sheet')];
    const coverSheet=allSheets.find(s=>s.getAttribute('name')==='الغلاف');
    if(!coverSheet)throw new Error('تعذر العثور على صفحة الغلاف الأصلية.');
    const coverRid=coverSheet.getAttributeNS(DOCREL,'id')||coverSheet.getAttribute('r:id');
    for(const s of allSheets)if(s!==coverSheet)sheets.removeChild(s);
    coverSheet.setAttribute('sheetId','1');
    for(const rel of [...relDoc.getElementsByTagNameNS(RELNS,'Relationship')]){
      if((rel.getAttribute('Type')||'').endsWith('/worksheet')&&rel.getAttribute('Id')!==coverRid || (rel.getAttribute('Type')||'').endsWith('/calcChain'))rel.remove();
    }
    const workbookView=wbDoc.getElementsByTagNameNS(NS,'workbookView')[0];if(workbookView){workbookView.setAttribute('activeTab','0');workbookView.setAttribute('firstSheet','0')}
    const used=new Set(['الغلاف']),names=[];
    for(let i=0;i<books.length;i++){
      const book=books[i],n=i+2,name=uniqueSheetName(book,used),rid=`rIdEmisGrade${n}`,path=`xl/worksheets/sheet${n}.xml`;
      onProgress?.(i,books.length,book,name);
      zip.file(path,fillGradeSheet(gradeXml,book,meta,dxfId));
      if(gradeRelXml)zip.file(`xl/worksheets/_rels/sheet${n}.xml.rels`,gradeRelXml);
      const sheet=wbDoc.createElementNS(NS,'sheet');sheet.setAttribute('name',name);sheet.setAttribute('sheetId',String(n));sheet.setAttributeNS(DOCREL,'r:id',rid);sheets.appendChild(sheet);
      const rel=relDoc.createElementNS(RELNS,'Relationship');rel.setAttribute('Id',rid);rel.setAttribute('Type',EXTREL);rel.setAttribute('Target',`worksheets/sheet${n}.xml`);relDoc.documentElement.appendChild(rel);
      const ov=ctDoc.createElementNS(CTNS,'Override');ov.setAttribute('PartName',`/xl/worksheets/sheet${n}.xml`);ov.setAttribute('ContentType','application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml');ctDoc.documentElement.appendChild(ov);
      names.push({name,book});
    }
    const renderedCover=fillCover(coverXml,books,meta);
    zip.file(coverPath,renderedCover.xml);
    addDefinedNames(wbDoc,names,renderedCover.lastRow);
    zip.file('xl/workbook.xml',serializer.serializeToString(wbDoc));
    zip.file('xl/_rels/workbook.xml.rels',serializer.serializeToString(relDoc));
    zip.file('[Content_Types].xml',serializer.serializeToString(ctDoc));
    await updateAppProperties(zip,['الغلاف',...names.map(x=>x.name)]);
    const bytes=await zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
    const filename=`دفتر علامات الاستاذ ${safeFile(meta.teacherName||'المعلم')}.xlsx`;
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    onProgress?.(books.length,books.length,null,null);
    return {filename,base64:btoa(binary)};

  }
  globalThis.SmartEmisExcel={exportMasterWorkbook,assessmentColumn};
})();
