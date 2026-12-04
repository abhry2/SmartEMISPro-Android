// Reads only the currently displayed assessment. Does not submit marks or navigate.
(() => {
  const clean = (v) => String(v ?? "").replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g," ").trim();
  const digital = (v) => clean(v).normalize("NFKC")
    .replace(/[٠-٩]/g,x=>String("٠١٢٣٤٥٦٧٨٩".indexOf(x)))
    .replace(/[۰-۹]/g,x=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(x))).replace(/[٫,،]/g,".");
  const label=(k)=>{const s=document.getElementById(k);return s?.tagName==="SELECT" && s.value && s.value!=="0" ? clean(s.selectedOptions?.[0]?.textContent) : "";};
  const error = (s)=>({error:s});
  function collect(checkColumn) {
    if(location.origin!=="https://emis.unrwa.org" || location.pathname.replace(/\/$/,"").toLowerCase()!=="/student/assessment/filltaughtstudentmarks")
      return error("افتح صفحة إدخال العلامات في EMIS واختَر صفًا وشعبة ومادة وتقييمًا.");
    const grade=label("Grades"),section=label("Section"),subject=label("Subject"),assessment=label("Assessments");
    if(!grade||!section||!subject||!assessment) return error("اختَر الصف والشعبة والمادة والتقييم وانتظر الجدول.");
    if(!checkColumn(assessment)) return error("هذا التقييم لا يطابق أعمدة قالب الدفتر. اختر تقييمًا فصليًا معروفًا.");
    const box=document.getElementById("std_list");
    const table=box?.querySelector("#assessment_std_list")||box?.querySelector("table");
    if(!table||!table.getClientRects().length) return error("جدول العلامات غير ظاهر. انتظر التحميل وأعد المحاولة.");
    if([...document.querySelectorAll('.dataTables_processing,.loading,[aria-busy=true]')].some(x=>x.getClientRects().length && getComputedStyle(x).visibility==='visible' && (x.contains(table)||box.contains(x))))
      return error("جدول العلامات ما زال يتحمّل.");
    const maxima=[...table.querySelectorAll("thead th.maxMark,thead th .maxMark")].map(node=> {
      const input=node.matches("input")?node:node.querySelector("input[readonly]");
      return digital(input?.value||node.textContent)
        .replace(/^(?:الدرجة\s+(?:العليا|القصوى)|الحد\s+الأعلى|العلامة\s+(?:العليا|العظمى))\s*[:：]?\s*/u,"")
        .replace(/^\(\s*([^()]*)\s*\)$/u,"$1").replace(/^من\s+/u,"").replace(/\s+درجة$/u,"").trim();
    }).filter(x=>x&&!/^(?:[—–\-.]+|N\/?A|غير متاح)$/i.test(x));
    if(!maxima.length || maxima.some(x=>!/^\d+(?:\.\d+)?$/.test(x)||Number(x)<=0||Number(x)>10000)
      || new Set(maxima.map(Number)).size!==1) return error("توقف السحب: ترويسة الدرجة العليا في EMIS غير رقمية أو غير واضحة.");
    const max=Number(maxima[0]);
    const header=[...(table.tHead?.rows[table.tHead.rows.length-1]?.cells||table.rows[0]?.cells||[])].map(x=>clean(x.textContent));
    const saved=header.findIndex(s=>/اخر.*درج.*محفوظ|آخر.*درج.*محفوظ|last.*saved.*(mark|grade)/i.test(s));
    const mark=header.findIndex(s=>/درج|علام|mark|grade|score/i.test(s)&&!/اخر|آخر|محفوظ|عليا|قصوى|max|last.*saved/i.test(s));
    const absence=header.findIndex(s=>/غياب|absen/i.test(s));
    const students=[],seen=new Set();
    const rowInput=cell=>[...(cell?.querySelectorAll("input[type=number],input[type=text],input:not([type])")||[])].find(x=>!x.disabled&&!x.hidden&&!x.readOnly&&!/غياب|absen|student|طالب|(?:^|[_-])id(?:$|[_-])/i.test(x.name+" "+x.id));
    for(const row of table.rows){
      if(!row.getClientRects().length) continue;
      const link=row.querySelector('a[href*="/Student/Home/StudentProfile/"]');
      const id=link?.getAttribute("href")?.match(/\/Student\/Home\/StudentProfile\/(\d+)(?:[/?#]|$)/i)?.[1];
      if(!id)continue;
      const name=clean(link.textContent);
      if(!name||seen.has(id))return error("توقف السحب: تعذر التحقق من اسم أو تكرّر معرّف طالب.");
      seen.add(id);
      const visibleCell=mark>=0?row.cells[mark]:null;
      let v=clean(rowInput(visibleCell)?.value||visibleCell?.textContent);
      if(!v){const candidates=[...row.cells].map(rowInput).filter(x=>x&&clean(x.value));if(candidates.length===1)v=clean(candidates[0].value);}
      if(!v&&saved>=0)v=clean(row.cells[saved]?.textContent);
      let n=digital(v);
      const absCell=absence>=0?row.cells[absence]:null;
      const cb=absCell?.querySelector("input[type=checkbox]");
      const absent=cb ? Boolean(cb.checked) : /^(?:غياب|غائب|absent|true)$/i.test(clean(absCell?.textContent));
      if(/^(?:—|–|-)$/.test(n))n="";
      if(absentGrade(n,absent))n="";
      if(n&&(!/^\d+(?:\.\d+)?$/.test(n)||Number(n)>max))return error("توقف السحب: توجد علامة غير رقمية أو أعلى من الحد المسموح.");
      students.push({studentId:id,name,no:String(students.length+1),marks:{[assessment]:{grade:n,absence:String(absent)}}});
    }
    if(!students.length)return error("ما في صفوف طلاب جاهزة للتصدير في التقييم المفتوح.");
    if(students.length>50)return error("القالب التجريبي يدعم 50 طالبًا. توقف التصدير حتى لا ينقص أي طالب.");
    const school=label("School")||clean(document.querySelector(".profile-data .profile-data-title")?.textContent);
    const teacherName=clean(document.querySelector(".profile-data-name")?.textContent);
    const academicYear=clean([...document.querySelectorAll('a[href="/"]')].find(a=>/^\d{4}\s*[-–—/]\s*\d{4}$/.test(digital(a.textContent)))?.textContent);
    return {teacherName,academicYear,schoolName:school,books:[{school,grade,section,subject,assessments:[assessment],assessmentMaxMarks:{[assessment]:max},assessmentStatus:{[assessment]:"DATA"},students}]};
  }
  function absentGrade(n,absent){return absent&&/^(?:غياب|غائب|absent)$/i.test(n);}
  window.__smartEmisReadCurrentAssessment=collect;
})();
