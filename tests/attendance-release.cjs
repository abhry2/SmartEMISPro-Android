const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const dir=path.join(__dirname,'../app/src/main/assets');
const src=f=>fs.readFileSync(path.join(dir,f),'utf8');
const date='2026-09-01', origin='https://emis.unrwa.org', ctx={grade:'7',section:'A',academicYear:'2026-2027',period:'1',date};
const html='<form id="xForm" action="/Student/Attendance/AddTeacher" method="post"><input id="LeaveFrom" value="01/09/2026"><input id="LeaveTo" value="01/09/2026"><table id="searchable1"></table><input id="ss"><button id="btn">تأكيد</button></form>';
function form(){
 const w=new JSDOM(html,{url:origin+'/Student/Attendance/AddAttendanceToMyStudents',runScripts:'outside-only'}).window;
 w.eval(src('attendance-save.js'));
 const table=w.document.querySelector('table');
 for(const [id,reason] of [['001',3],['002',1]]){
   const tr=table.insertRow(); tr.insertCell().innerHTML='<a href="/Student/Home/StudentProfile/'+id+'">Fixture</a><input class="check-item" type="checkbox" name="ArrayID" value="'+id+'"><select class="ArrayReason"><option value="1">حاضر</option><option value="2">مبرر</option><option value="3">غير مبرر</option></select>';
   tr.querySelector('select').value=reason;
   tr.querySelector('input').onclick=()=>{tr.querySelector('select').value='3';};
 }
 w.jQuery=el=>({val(x){el.value=x;return this},trigger(type){el.dispatchEvent(new w.Event(type,{bubbles:true}));return this}});
 w.UpdateValues=()=>{w.document.querySelector('#ss').value=[...table.querySelectorAll(':checked')].filter(c=>c.tagName==='INPUT').map(c=>c.closest('tr').querySelector('select').value).join(',')};
 return w;
}
async function dayRun(job,server,commit){
 const win=form(), doc=win.document;
 doc.body.insertAdjacentHTML('afterbegin','<div class="profile-data"><b class="profile-data-title">Fixture School</b></div><b class="profile-data-name">Same</b><a href="/">2026-2027</a><input id="Grade" value="7"><select id="Section"><option value="A">A</select>');
 const from=doc.querySelector('#LeaveFrom'),to=doc.querySelector('#LeaveTo');
 from.value=to.value='31/08/2026';
 for(const tr of doc.querySelectorAll('tr'))tr.querySelector('select').value=String(server.get(tr.querySelector('input').value)+1);
 const sets=win.jQuery,hooks=new Map();
 let clicks=0,reads=0;
 doc.forms[0].onsubmit=e=>{e.preventDefault();clicks++;if(commit)for(const c of doc.querySelectorAll('.check-item:checked'))server.set(c.value,Number(c.closest('tr').querySelector('select').value)-1);};
 function lookup(){
   const settings={url:'/lookup/SectionStudentAttendanceGradeLeader',data:{date:from.value,dateTo:to.value}},token={};
   hooks.get('ajaxSend.smartLivePull')(null,token,settings);
   const Data=[...server].map(([ID,code])=>({ID,Name:'Fixture',Section:'A',HasRecord:code!==0,ReasonId:code+1}));
   reads++;
   hooks.get('ajaxSuccess.smartLivePull')(null,token,settings,{Message:0,Data});
 }
 win.jQuery=el=>el===doc?{on:(k,fn)=>hooks.set(k,fn),off:()=>hooks.clear()}:el===from?{datepicker:(action,d)=>{
   if(action==='getDate')return new win.Date(2026,7,31);
   from.value=[String(d.getDate()).padStart(2,'0'),String(d.getMonth()+1).padStart(2,'0'),d.getFullYear()].join('/');lookup();
 },trigger:lookup}:sets(el);
 win.jQuery.fn={datepicker(){}};
 Object.defineProperty(win,'crypto',{value:require('node:crypto').webcrypto});win.TextEncoder=TextEncoder;
 for(const f of ['attendance-workbook.js','attendance-months.js','attendance-live.js'])win.eval(src(f));
 const tx={accountHash:'a'.repeat(64),job};win.__smartEmisAndroidExport=tx;
 try{await win.pullLiveAttendance(tx,null);return {state:tx.state,clicks,reads};}finally{win.close();}
}
(async()=>{
 const job={...ctx,rows:[{studentId:'001',before:2,after:0},{studentId:'002',before:0,after:1}]};
 const reply={rows:[{studentId:'001',code:2},{studentId:'002',code:0}],writable:true};
 const w=form();let submitted=0;
 w.document.forms[0].onsubmit=e=>{e.preventDefault();submitted++};
 assert.throws(()=>w.submitAttendanceForm(job,{...reply,writable:false},()=>true));
 assert.throws(()=>w.submitAttendanceForm(job,{...reply,holiday:true},()=>true));
 assert.throws(()=>w.submitAttendanceForm(job,reply,()=>false));assert.equal(submitted,0);
 w.submitAttendanceForm(job,reply,()=>true);assert.equal(submitted,1);
 assert.equal(w.document.querySelector('#ss').value,'1,2');
 w.close();
 const v=new JSDOM('',{runScripts:'outside-only'}).window;
 v.JSZip=require(path.join(dir,'jszip.min.js'));
 for(const f of ['attendance-workbook.js','attendance-export.js'])v.eval(src(f));
 const books=v.AttendanceWorkbook.group([{requested:ctx,confirmed:ctx,rows:[{studentId:'001',name:'Fixture',code:0}]}]);
 const id='a'.repeat(64),other='b'.repeat(64),template=fs.readFileSync(path.join(dir,'attendance.xlsx'));
 const bytes=async binding=>(await v.SmartEmisAttendanceExcel.exportAttendanceWorkbook({books,binding,teacherName:'Same'},template)).bytes;
 await assert.rejects(v.AttendanceWorkbook.preview(await bytes(''),[],null,true),/UNBOUND/);
 const meta=await v.AttendanceWorkbook.preview(await bytes(id),[],null,true);
 assert.equal(meta.binding,id);assert.deepEqual(Array.from(meta.dates),[]);
 const data=await bytes(id), identity={teacher:'Same',binding:id,locked:[]};
 assert.equal((await v.AttendanceWorkbook.preview(data,books,identity)).length,0);
 await assert.rejects(v.AttendanceWorkbook.preview(data,books,{...identity,binding:other}));
 await assert.rejects(v.AttendanceWorkbook.preview(await bytes(''),books,identity));
 const binding=require('node:crypto').createHash('sha256').update(JSON.stringify(['attendance-v1','a'.repeat(64),'Fixture School'])).digest('hex');
 const run={...job,binding},server=new Map([['001',2],['002',0]]);
 const write=await dayRun(run,server,true);
 assert.deepEqual(write,{state:'clicked',clicks:1,reads:1});
 assert.deepEqual(await dayRun({...run,verify:true},server,false),{state:'verified',clicks:0,reads:1});
 const unknown=new Map([['001',2],['002',0]]);
 assert.equal((await dayRun(run,unknown,false)).clicks,1);
 await assert.rejects(dayRun({...run,verify:true},unknown,false));
 await assert.rejects(dayRun({...run,binding:'b'.repeat(64)},unknown,true));
 console.log('Verified exact posted IDs and values, explicit presence, locked/holiday/context rejection and same-name cross-account/legacy workbook rejection.');
 v.close();
})().catch(e=>{console.error(e);process.exitCode=1});
