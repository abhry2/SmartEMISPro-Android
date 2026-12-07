(() => {
  const fail = message => { throw new Error(message); };
  const iso = date => date.toISOString().slice(0,10);
  function dateValue(value) {
    const date = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(+date) || iso(date) !== value) fail('تاريخ غير صالح');
    return date;
  }
  function dates(mode, value, end) {
    let start = value;
    if (mode === 'day') end = start;
    else if (mode === 'month') {
      start = value + '-01';
      const next = dateValue(start);
      next.setUTCMonth(next.getUTCMonth()+1,0);
      end = iso(next);
    } else if (mode !== 'semester1') fail('فترة غير معروفة');
    const first = dateValue(start), last = dateValue(end);
    if (last < first || last-first > 366*86400000) fail('فترة غير صالحة');
    const result = [];
    for (const day = first; day <= last; day.setUTCDate(day.getUTCDate()+1)) {
      if (![5,6].includes(day.getUTCDay())) result.push(iso(day));
    }
    return result;
  }
  function group(days) {
    const groups = new Map(), used = new Set();
    for (const {requested, confirmed, rows, holiday} of days) {
      const fields = ['academicYear','period','grade','section','date'];
      for (const k of fields) {
        if (typeof requested[k] !== 'string' || !requested[k].trim() || requested[k] !== confirmed[k]) fail('سياق غير مؤكد');
      }
      if (!dates('day',requested.date).length || !Array.isArray(rows) ||
        (holiday===true ? confirmed.holiday!==true || rows.length!==0 : !rows.length)) fail('يوم بلا كشف مؤكد');
      const key = JSON.stringify(fields.map(k=>requested[k]));
      if (used.has(key)) fail('تكرار اليوم');
      used.add(key);
      const {grade,section,period,academicYear,date} = requested;
      const [year,month,day] = date.split('-').map(Number);
      const groupKey = JSON.stringify([grade,section,period,academicYear,year,month]);
      if (!groups.has(groupKey)) groups.set(groupKey,{grade,section,period,academicYear,year,month,holidays:[],roster:new Map()});
      const group=groups.get(groupKey);
      if(holiday===true){group.holidays.push(day);continue;}
      const roster = group.roster;
      for (const {studentId,name,code} of rows) {
        if (typeof studentId !== 'string' || !/^\d+$/.test(studentId) || ![0,1,2].includes(code)) fail('سجل غير صالح');
        if (!roster.has(studentId)) roster.set(studentId,{studentId,name,no:roster.size+1,days:{}});
        const entries = roster.get(studentId).days;
        if (day in entries) fail('تكرار رقم الطالب');
        entries[day] = code;
      }
    }
    return [...groups.values()].map(({roster,...book})=>({...book,students:[...roster.values()]}));
  }
  const elements = (node,tag) => [...node.getElementsByTagNameNS('*',tag)];
  async function preview(bytes, books, identity, inspectOnly=false) {
    if (!bytes.byteLength || bytes.byteLength > 8*1024*1024) fail('حجم ملف غير صالح');
    if (bytes[0]!==0x50 || bytes[1]!==0x4b) fail('NOT_XLSX');
    let zip;
    try { zip=await JSZip.loadAsync(bytes); } catch { fail('ZIP'); }
    if (!zip.file('xl/workbook.xml')) fail('NOT_XLSX');
    const entries = Object.values(zip.files);
    if (entries.length > 512 || entries.reduce((n,e)=>n+(e._data?.uncompressedSize||0),0)>32*1024*1024) fail('دفتر كبير');
    async function xml(path) {
      const item = zip.file(path);
      if (!item) fail('ملف Excel غير مكتمل');
      const source = await item.async('string');
      if (/<!DOCTYPE/i.test(source)) fail('XML غير صالح');
      const doc = new DOMParser().parseFromString(source,'application/xml');
      if (elements(doc,'parsererror').length) fail('XML غير صالح');
      return doc;
    }
    const strings = zip.file('xl/sharedStrings.xml') ? elements(await xml('xl/sharedStrings.xml'),'si').map(si=>elements(si,'t').map(t=>t.textContent).join('')) : [];
    const rels = elements(await xml('xl/_rels/workbook.xml.rels'),'Relationship');
    const sheets = elements(await xml('xl/workbook.xml'),'sheet');
    const changes = [], seen = new Set(), explicit=new Set();
    let fileIdentity=null;
    for (const sheet of sheets) {
      const id = sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
      const links = rels.filter(r=>r.getAttribute('Id')===id && r.getAttribute('Type')?.endsWith('/worksheet'));
      const target = links.length===1 && links[0].getAttribute('Target')?.replace(/^\/xl\//,'');
      if (!target || !/^worksheets\/sheet\d+\.xml$/.test(target)) fail('ورقة غير صالحة');
      const cells = new Map();
      for (const cell of elements(await xml('xl/'+target),'c')) {
        const ref = cell.getAttribute('r');
        if (cells.has(ref)) fail('خلية مكررة');
        cells.set(ref,cell);
      }
      function invalidCell(ref) {
        const e=new Error('CELL');
        e.sheet=sheet.getAttribute('name')||String(sheets.indexOf(sheet)+1);
        e.ref=ref;
        throw e;
      }
      function value(ref) {
        const cell = cells.get(ref);
        if (!cell) return '';
        if (elements(cell,'f').length) invalidCell(ref);
        const type = cell.getAttribute('t'), raw = elements(cell,'v')[0]?.textContent ?? '';
        if (type==='s') {
          if (!/^\d+$/.test(raw) || strings[Number(raw)]===undefined) invalidCell(ref);
          return strings[Number(raw)];
        }
        if (type==='inlineStr') return elements(cell,'t').map(t=>t.textContent).join('');
        if (type && type!=='n' && type!=='str') invalidCell(ref);
        return raw;
      }
      function attendanceCode(ref) {
        const raw=value(ref);
        if(raw==='')return null;
        if(!/^[012](?:\.0+)?$/.test(raw))invalidCell(ref);
        return Number(raw);
      }
      if(inspectOnly){
        const binding=value('AK3');
        const scope=JSON.parse(value('AK1')),teacher=value('B1'),account=value('AK54');
        if(!Array.isArray(scope)||scope.length!==4||scope.some(x=>typeof x!=='string'||!x.trim())||!teacher||value('AK2')!=='Student_ID')fail('INVALID');
        if(!binding)fail('UNBOUND');
        if(!/^[a-f0-9]{64}$/.test(binding))fail('INVALID');
        if(account && !/^[a-f0-9]{64}$/.test(account))fail('INVALID');
        const year=Number(value('Q1')),month=Number(value('S1'));
        if(!Number.isInteger(year)||year<2000||year>2100||!Number.isInteger(month)||month<1||month>12||seen.has(year*12+month))fail('INVALID');
        if(value('J1')!==scope[0].replace(/^الصف\s*/,'').trim()+' - '+scope[1].replace(/^الشعبة\s*/,'').trim())fail('INVALID');
        seen.add(year*12+month);
        const ids=new Set();
        for(let r=4;r<=53;r++){
          const id=value('AK'+r);
          if(id){if(!/^\d+$/.test(id)||ids.has(id))fail('INVALID');ids.add(id);}
          for(let day=1;day<=31;day++){
            const n=day+2,col=n<=26?String.fromCharCode(64+n):'A'+String.fromCharCode(64+n-26);
            if(attendanceCode(col+r)===null)continue;
            if(!id)invalidCell(col+r);
            const iso=[year,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
            if(!Number.isFinite(Date.parse(iso)) || new Date(iso).toISOString().slice(0,10)!==iso || !dates('day',iso).length)invalidCell(col+r);
            const header=cells.get(col+'3'),formula=header && elements(header,'f')[0]?.textContent;
            if(formula ? formula!=='IF(COLUMN()-2<=DAY(DATE($Q$1,$S$1+1,0)),COLUMN()-2,"")' : value(col+'3')!==String(day))fail('INVALID');
            explicit.add(iso);
          }
        }
        const common={binding,teacher,account,scope};
        if(fileIdentity && JSON.stringify(common)!==JSON.stringify(fileIdentity.common))fail('MIXED');
        if(!fileIdentity)fileIdentity={common,roster:null};
        const sorted=[...ids].sort();
        if(sorted.length){
          if(fileIdentity.roster && JSON.stringify(sorted)!==JSON.stringify(fileIdentity.roster))fail('MIXED');
          fileIdentity.roster=sorted;
        }
        continue;
      }
      const book = books.find(b=>value('AK1')===JSON.stringify([b.grade,b.section,b.period,b.academicYear]) && value('Q1')===String(b.year) && value('S1')===String(b.month));
      if(!book && identity?.selective===true)continue; // Identical bytes passed the prior full-file scan.
      if (!book || seen.has(book) || value('AK2')!=='Student_ID' || value('J1')!==book.grade.replace(/^الصف\s*/,'').trim()+' - '+book.section.replace(/^الشعبة\s*/,'').trim()) fail('هوية ورقة غير مطابقة');
      if(identity && 'binding' in identity && (!/^[a-f0-9]{64}$/.test(identity.binding)||value('AK3')!==identity.binding))fail('ربط الحساب والمدرسة غير مطابق');
      if(identity && (!identity.teacher || value('B1')!==identity.teacher))fail('هوية المعلم لا تطابق الملف');
      seen.add(book);
      if(identity?.selective && !book.students.length && book.holidays?.length)continue;
      const ids = new Set();
      for (let r=4;r<=53;r++) {
        const studentId = value('AK'+r);
        const student = book.students.find(s=>s.studentId===studentId);
        if (studentId && (!student || ids.has(studentId))) fail('رقم طالب مجهول أو مكرر');
        if(identity && student && value('B'+r)!==student.name)fail('اسم الطالب ورقمه غير مطابقين');
        if(studentId)ids.add(studentId);
        for (let day=1;day<=31;day++) {
          const n=day+2, col=n<=26?String.fromCharCode(64+n):'A'+String.fromCharCode(64+n-26);
          const after = attendanceCode(col+r);
          if (after===null) continue;
          const header=cells.get(col+'3');
          const formula=header && elements(header,'f')[0]?.textContent;
          const validDay=formula ? formula==='IF(COLUMN()-2<=DAY(DATE($Q$1,$S$1+1,0)),COLUMN()-2,"")' : value(col+'3')===String(day);
          if(identity?.selective && book.holidays?.includes(day))continue;
          if (!validDay || !student || !(day in student.days)) fail('قيمة أو يوم غير مؤكد');
          const before = student.days[day];
          const isoDay=[book.year,String(book.month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
          if(identity && identity.locked.includes(isoDay))continue;
          if (before!==after) changes.push({grade:book.grade,section:book.section,academicYear:book.academicYear,period:book.period,date:[book.year,String(book.month).padStart(2,'0'),String(day).padStart(2,'0')].join('-'),studentId,before,after});
        }
      }
      if(identity && ids.size!==book.students.length)fail('قائمة الطلاب غير مكتملة');
    }
    if (!sheets.length) fail('دفتر فارغ');
    if(inspectOnly)return {...fileIdentity.common,roster:fileIdentity.roster||[],dates:[...explicit].sort()};
    return changes;
  }
  globalThis.AttendanceWorkbook = {dates,group,preview};
})();
