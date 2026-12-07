const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const a=path.resolve(__dirname,'../app/src/main/assets');
const label=['التقويم الأول - الفصل الأول','التقويم الثاني - الفصل الأول'];
const select=(id)=>`<select id="${id}"><option value="">اختيار</option></select>`;
const html=['Grades','Section','Subject','Assessments'].map(select).join('')+'<section id="std_list"></section>';
function fixture(stale=false, scoped=null, reuse=null) {
 const w=new JSDOM(html,{url:'https://emis.unrwa.org/Student/Assessment/FillTaughtStudentMarks',runScripts:'outside-only'}).window;
 w.HTMLElement.prototype.getClientRects=()=>[{}];
 w.JSZip=require(path.join(a,'jszip.min.js'));
 for(const x of ['android-excel.js','marks-current.js','marks-batch.js'])w.eval(fs.readFileSync(path.join(a,x),'utf8'));
 const by=id=>w.document.getElementById(id);
 const opts=(id,ls)=>{by(id).innerHTML='<option value="">اختيار</option>'+ls.map(([id,n])=>`<option value="${id}">${n}</option>`).join('')};
 const log=[];
 const requested=new Map();
 let hidden=false;
 Object.defineProperty(w.document,'visibilityState',{get:()=>hidden?'hidden':'visible'});

 const handlers=new Map();
 function fire(kind,...args){
   handlers.get(kind+'.smartEmisScoped')?.({},...args);
   handlers.get(kind+'.smartEmisRows')?.({},...args);
 }
 w.jQuery=el=>el===w.document?{
  on:(evt,fn)=>handlers.set(evt,fn),
  off:evt=>handlers.delete(evt)
 }:{selectpicker(){},trigger(){throw Error('Only one native input/change path expected.')}};
 w.jQuery.active=1; // Background activity unrelated to cascade should not block.

 const listeners={
  Grades(){opts('Section',[['a','أ'],['b','ب']]);opts('Subject',[]);opts('Assessments',[])},
  Section(){
   const section=by('Section').value, choices=[['m','رياضيات'],['s','علوم']];
   if(stale&&section==='b')return;
   if(scoped&&section==='b'){
    const xhr={}, url='/Student/Assessment/GetSubjects?sectionId='+ (scoped==='wrong-context'?'a':section);
    fire('ajaxSend',xhr,{url});
    let rows=choices.map(([value,text])=>({value,text}));
    if(scoped==='wrong-response') rows=[{value:'u',text:'لغة'}];
    fire('ajaxSuccess',xhr,{url},rows);
    fire('ajaxComplete',xhr);
    return;
   }
   opts('Subject',choices);opts('Assessments',[]);
  },
  Subject(){if(reuse&&by('Subject').value==='s')return;opts('Assessments',[['x',label[0]],['y',label[1]]]);by('std_list').innerHTML=''},
  Assessments(){
   const grade=Number(by('Grades').value), sec=by('Section').value, sub=by('Subject').value;
   const num=by('Assessments').value==='x'?1:2;
   const key=`${grade}/${sec}/${sub}/${num}`;
   const count=(requested.get(key)||0)+1;
   requested.set(key,count);
   if(reuse==='stale-rows'&&sub==='s')return;
   if(reuse==='retry-rows'&&sub==='s'&&num===1&&count===1){
     hidden=true;
     return; // No DOM refresh until the exact same target is reselected.
   }
   if(reuse==='retry-rows'&&sub==='s'&&num===1&&count===2)hidden=false;
   if(reuse==='blocked-ajax'&&sub==='s'&&num===1){
     fire('ajaxSend',{}, {url:'/Student/Assessment/GetStudentMarks?assessmentId=x'});
     return; // A pending known request must block a duplicate retry.
   }
   if(grade===6&&sec==='a'&&sub==='s'){
    by('std_list').innerHTML='<p>لا توجد بيانات</p>';return;
   }
   const val=grade+(sec==='a'?1:2)+(sub==='m'?1:3)+num;
   const id=grade*100+(sec==='a'?1:2);
   by('std_list').innerHTML=`<table id="assessment_std_list"><thead><tr><th>الاسم</th><th>العلامة</th><th>آخر درجة محفوظة</th><th class="maxMark">${num===1?20:25}</th></tr></thead><tbody><tr><td><a href="/Student/Home/StudentProfile/${id}">طالب اختبار ${id}</a></td><td><input value="${val}"></td><td>${val}</td></tr></tbody></table>`;
  }
 };
 for(const [k,fn] of Object.entries(listeners))by(k).addEventListener('change',()=>{log.push([k,by(k).value]);fn();});
 opts('Grades',[['6','السادس'],['7','السابع']]);
 let time=0;
 w.Date.now=()=>{time+=stale?120:180;return time};
 w.setTimeout=((original)=>fn=>original(fn,1))(w.setTimeout);
 return [w,log];
}
(async()=>{
 let [w,log]=fixture();
 let updates=[], diagnostic=[];
 const data=await w.SmartEmisBatch.collectAll(w.SmartEmisExcel.assessmentColumn,()=>false,(...p)=>updates.push(p),(...v)=>diagnostic.push(v));
 assert.equal(data.books.length,7);
 assert.equal(data.emptyBooks,1);
 assert.deepEqual(Array.from(data.books,b=>[b.grade,b.section,b.subject]),[
  ['السادس','أ','رياضيات'],['السادس','ب','رياضيات'],['السادس','ب','علوم'],
  ['السابع','أ','رياضيات'],['السابع','أ','علوم'],['السابع','ب','رياضيات'],['السابع','ب','علوم']]);
 assert.deepEqual(log.filter(x=>x[0]==='Grades'),[['Grades','6'],['Grades','7']]);
 assert.equal(log.filter(x=>x[0]==='Assessments').length,16);
 assert.equal(data.books[0].students[0].marks[label[0]].grade,'9');
 assert.equal(data.books[6].students[0].marks[label[1]].grade,'14');
 assert.deepEqual({...updates[0].at(-1)},{percent:0,sections:0,assessments:0});
 assert.deepEqual({...updates.at(-1).at(-1)},{percent:96,sections:4,assessments:16});
 for(let i=1;i<updates.length;i++) for(const key of ['percent','sections','assessments'])
   assert(updates[i][4][key]>=updates[i-1][4][key]);
 assert.deepEqual(diagnostic[0],['WAIT_GRADES',0,0]);
 assert.deepEqual(diagnostic.at(-1),['DONE',7]);
 assert(diagnostic.some(v=>v[0]==='ROWS_CONFIRMED'));
 assert(diagnostic.every(([code,...counters])=>/^[A-Z_]+$/.test(code)&&counters.every(Number.isInteger)));
 const xlsx=await w.SmartEmisExcel.exportMasterWorkbook(data,fs.readFileSync(path.join(a,'mark.xlsx')));
 assert.ok(xlsx.base64.length > 0);
 w.close();
 [w]=fixture(true);
 await assert.rejects(w.SmartEmisBatch.collectAll(w.SmartEmisExcel.assessmentColumn),/قائمة المواد الجديدة/);
 w.close();
 [w]=fixture(false,'identical');
 assert.equal((await w.SmartEmisBatch.collectAll(w.SmartEmisExcel.assessmentColumn)).books.length,7);
 w.close();
 for(const mode of ['wrong-context','wrong-response']) {
  [w]=fixture(false,mode);
  await assert.rejects(w.SmartEmisBatch.collectAll(w.SmartEmisExcel.assessmentColumn),/قائمة المواد الجديدة/);
  w.close();
 }
 [w]=fixture(false,null,'fresh-rows');
 diagnostic=[];
 assert.equal((await w.SmartEmisBatch.collectAll(w.SmartEmisExcel.assessmentColumn,()=>false,()=>{},(...v)=>diagnostic.push(v))).books.length,7);
 assert.equal(diagnostic.filter(v=>v[0]==='ASSESSMENTS_REUSED').length,4);
 w.close();
 [w]=fixture(false,null,'stale-rows');
 diagnostic=[];
 await assert.rejects(w.SmartEmisBatch.collectAll(w.SmartEmisExcel.assessmentColumn,()=>false,()=>{},(...v)=>diagnostic.push(v)),
   e=>e.code==='EXPORT_ROWS_UNAVAILABLE'&&/تعذّر تأكيد تحميل جدول التقييم الجديد/.test(e.message));
 assert(diagnostic.some(v=>v[0]==='ASSESSMENTS_REUSED'));
 assert.equal(diagnostic.at(-1)[0],'BLOCKED_ROWS');
 w.close();
 // A checkpoint is added only for a fully validated subject, then resumes it
 // inside its exact confirmed school/year/teacher/scope on a new WebView.
 const checkpointScope=(w,year='2026-2027',school='مدرسة تجريبية')=>{
   const d=w.document;
   d.body.insertAdjacentHTML('afterbegin',`<a href="/">${year}</a><div class="profile-data-name">معلم تجريبي</div><select id="School"><option value="z">${school}</option></select>`);
 };
 let prior=[];
 [w]=fixture();
 checkpointScope(w);
 const first=await w.SmartEmisBatch.collectAll(w.SmartEmisExcel.assessmentColumn,()=>false,()=>{},()=>{},{save:async record=>{prior.push(JSON.parse(JSON.stringify(record)));return true;}});
 assert.equal(prior.length,7);
 assert.equal(first.books.length,7);
 w.close();
 [w,log]=fixture();
 checkpointScope(w);
 diagnostic=[];
 const resumed=await w.SmartEmisBatch.collectAll(w.SmartEmisExcel.assessmentColumn,()=>false,()=>{},(...e)=>diagnostic.push(e),{records:[prior[0]]});
 assert.equal(resumed.books.length,7);
 assert.equal(log.filter(x=>x[0]==='Assessments').length,14);
 assert(diagnostic.some(e=>e[0]==='BOOK_RESTORED'));
 w.close();
 for(const mismatch of [['2025-2026','مدرسة تجريبية'],['2026-2027','مدرسة أخرى']]){
   [w,log]=fixture();
   checkpointScope(w,...mismatch);
   await w.SmartEmisBatch.collectAll(w.SmartEmisExcel.assessmentColumn,()=>false,()=>{},()=>{},{records:[prior[0]]});
   assert.equal(log.filter(x=>x[0]==='Assessments').length,16);
   w.close();
 }
 // Interrupted first assessment of the second sibling after one book checkpoint.
 [w,log]=fixture(false,null,'retry-rows');
 checkpointScope(w);
 diagnostic=[];
 const recovered=await w.SmartEmisBatch.collectAll(w.SmartEmisExcel.assessmentColumn,()=>false,()=>{},(...e)=>diagnostic.push(e),{records:[prior[0]]});
 assert.equal(recovered.books.length,7);
 assert.equal(diagnostic.filter(e=>e[0]==='ROWS_RETRY').length,4);
 assert.equal(diagnostic.filter(e=>e[0]==='ROWS_RETRY_OK').length,4);
 assert.equal(diagnostic.filter(e=>e[0]==='BOOK_RESTORED').length,1);
 assert.equal(log.filter(x=>x[0]==='Assessments').length,18); // 16 normal - 2 reused + 4 retry
 const pair=log.findIndex((x,i)=>x[0]==='Assessments'&&x[1]==='x'&&log[i+1]?.[0]==='Assessments'&&log[i+1]?.[1]==='x');
 assert(pair>=0,'retry must stay on the exact same evaluation');
 w.close();
 [w,log]=fixture(false,null,'blocked-ajax');
 diagnostic=[];
 await assert.rejects(
    w.SmartEmisBatch.collectAll(w.SmartEmisExcel.assessmentColumn,()=>false,()=>{},(...e)=>diagnostic.push(e)),
    e=>e.code==='EXPORT_ROWS_UNAVAILABLE');
 assert.equal(diagnostic.filter(e=>e[0]==='ROWS_RETRY').length,0);
 assert.equal(log.filter(x=>x[0]==='Assessments').length,3);
 w.close();
 console.log('Whole-book retry: one same target, hidden timing, checkpoint retained, stale tables rejected, and in-flight requests not duplicated.');
 console.log('Private checkpoint handoff: complete book reused only for exact verified scope, old school/year rescanned.');
 console.log('Automatic grade/section/subject traversal from no selection, identical rebuilt child lists, explicit no-data and one workbook passed; stale lists rejected.');
})().catch(e=>{console.error(e);process.exitCode=1});
