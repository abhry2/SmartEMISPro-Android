const assert=require('node:assert/strict'), fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const dir=path.join(__dirname,'../app/src/main/assets');
const source=name=>fs.readFileSync(path.join(dir,name),'utf8');
const route='https://emis.unrwa.org/Student/Attendance/AddAttendanceToMyStudents';
async function run(mode){
 const html='<div class="profile-data"><b class="profile-data-title">مدرسة وهمية</b></div><b class="profile-data-name">معلم/وهمي</b><a href="/">2026-2027</a><input id="Grade" value="الصف السابع"><select id="Section"><option value="A">أ</select><input id="LeaveFrom"><input id="LeaveTo"><table><tr><td><a href="/Student/Home/StudentProfile/101">طالب وهمي</a></table>';
 const preloaded=['preloaded','nochange','late','chrome-success','native-change'].includes(mode);
 const doc=preloaded ? html.replace('<div class="profile-data"><b class="profile-data-title">مدرسة وهمية</b></div>','')
   .replace('<input id="Grade" value="الصف السابع"><select id="Section"><option value="A">أ</select>','<input id="classroom" readonly value="الصف السابع"><input id="roomLetter" readonly value="أ">')
   .replace('<input id="LeaveFrom"><input id="LeaveTo">','<input id="LeaveFrom" value="24/08/2026"><input id="LeaveTo" value="24/08/2026">') : html;
 const w=new JSDOM(doc+(mode==='old-banner'?'<div class="alert alert-danger">تم إدراج هذا اليوم عطلة رسمية</div>':''),{runScripts:'outside-only',url:mode==='expired'?'https://emis.unrwa.org/Login':route}).window;
 const hooks=new Map();let calls=0,prefilter;const dates=[];const progress=[];
 function lookup(){
   calls++;const date=w.document.querySelector('#LeaveFrom').value,token={};
   const settings={url:'/lookup/SectionStudentAttendanceGradeLeader',data:{date:mode==='stale'?'01/01/2000':date,dateTo:date}};
   if(['holiday','banner','old-banner','empty-unmarked'].includes(mode)&&date==='25/08/2026'){
     dates.push(date);progress.push([w.__smartEmisAndroidExport.done,w.__smartEmisAndroidExport.total,w.__smartEmisAndroidExport.semesterTotal]);
     hooks.get('ajaxSend.smartLivePull')(null,token,settings);
     if(mode==='banner'){
       const a=w.document.createElement('div'); a.className='alert alert-danger';a.textContent='تم إدراج هذا اليوم عطلة رسمية';
       w.document.body.prepend(a);
     }
     hooks.get('ajaxSuccess.smartLivePull')(null,token,settings,{Message:mode==='holiday'?'2':0,Data:[]});
     return;
   }
   dates.push(date);progress.push([w.__smartEmisAndroidExport.done,w.__smartEmisAndroidExport.total,w.__smartEmisAndroidExport.semesterTotal]);
   const send=hooks.get('ajaxSend.smartLivePull'), receive=hooks.get('ajaxSuccess.smartLivePull');
   if(mode==='chrome-success'){
     const prior={url:'/Student/Attendance/lookup/SectionStudentAttendanceGradeLeader',data:{date:'21/08/2026',dateTo:'21/08/2026'}};
     receive(null,{},prior,{Message:0,Data:[{ID:'999',Section:'ب',HasRecord:false}]});
     const reply={...settings,url:'/Student/Attendance/lookup/SectionStudentAttendanceGradeLeader/'};
     receive(null,token,reply,{Message:0,Data:[{ID:'101',Section:'أ',Name:'طالب وهمي',HasRecord:false}]});
     return;
   }
   if(['jsonp','jsonp-conflict'].includes(mode)){
     const settings={url:'/lookup/SectionStudentAttendanceGradeLeader/?date='+encodeURIComponent(date)+'&dateTo='+encodeURIComponent(date),global:false};
     const original={data:{date,dateTo:mode==='jsonp-conflict'?'01/01/2000':date}};
     prefilter(settings,original,{done(fn){w.setTimeout(()=>fn({Message:'0',Data:[{ID:'101',Section:'أ',Name:'طالب وهمي',HasRecord:'true',ReasonId:'2'}]}),0);}});
     return;
   }
   if(mode==='late'){
     const old={}; const oldSettings={...settings,data:{date:'01/01/2000',dateTo:'01/01/2000'}};
     send(null,token,settings); send(null,old,oldSettings);
     receive(null,old,oldSettings,{Message:0,Data:[{ID:'999',Section:'ب',HasRecord:false}]});
   }else send(null,token,settings);
   hooks.get('ajaxSuccess.smartLivePull')(null,token,settings,{Message:0,Data:[{ID:'101',Section:'أ',Name:'طالب وهمي',HasRecord:false,ReasonId:0}]});
 }
 w.jQuery=el=>el===w.document?{on:(k,v)=>hooks.set(k,v),off:()=>hooks.clear()}:{datepicker:(_,d)=>{if(mode==='nochange')return;el.value=[String(d.getDate()).padStart(2,'0'),String(d.getMonth()+1).padStart(2,'0'),d.getFullYear()].join('/');if(!preloaded||mode==='late'||mode==='chrome-success')lookup();},trigger:event=>{
   if(mode==='native-change')return;
   lookup();
 }};
 if(mode==='native-change')w.document.querySelector('#LeaveFrom').addEventListener('change',lookup);
 w.jQuery.Event=(type,detail)=>({type,...detail});
 w.jQuery.fn={datepicker(){}};
 w.jQuery.ajaxPrefilter=fn=>{prefilter=fn};
 const RealDate=w.Date;w.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[['holiday','banner','old-banner','empty-unmarked'].includes(mode)?'2026-08-26T12:00:00Z':'2026-08-24T12:00:00Z']));}};
 const timeout=w.setTimeout.bind(w);w.setTimeout=(fn,ms)=>timeout(fn,['stale','nochange','jsonp-conflict'].includes(mode)?Math.min(10,ms):['preloaded','native-change'].includes(mode)&&ms===700?10:ms);
 for(const name of ['attendance-workbook.js','attendance-months.js','attendance-live.js'])w.eval(source(name));
 let books=null,exported=null;
 Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});w.TextEncoder=TextEncoder;
 w.SmartEmisAttendanceExcel={exportAttendanceWorkbook:async data=>{exported=data;books=data.books;assert.equal(data.teacherName,"معلم/وهمي");return {bytes:new Uint8Array([80,75])}}};
 const tx=mode==='preloaded'?{accountHash:'a'.repeat(64)}:{};w.__smartEmisAndroidExport=tx;
 try {
   if(['holiday','banner'].includes(mode)){
     await w.pullLiveAttendance(tx,[]);
     assert.equal(tx.state,'ready');assert.equal(tx.done,4);
     assert.deepEqual(dates,['23/08/2026','24/08/2026','25/08/2026','26/08/2026']);
     assert.deepEqual(Array.from(books[0].holidays),[25]);
     assert.equal(books[0].students[0].days[25],undefined);
     assert.equal(books[0].students[0].days[26],0);
   }else if(['ok','preloaded','late','jsonp','chrome-success','native-change'].includes(mode)){
     await w.pullLiveAttendance(tx,[]);
     assert.equal(tx.state,'ready');assert.match(tx.filename,/^غياب_الصف السابع_الشعبة أ_معلم_وهمي\.xlsx$/);assert.equal(calls,2);assert.deepEqual(dates,['23/08/2026','24/08/2026']);
     assert.deepEqual(progress,[[0,2,97],[1,2,97]]);
     assert.equal(tx.done,2);
     assert.equal(books[0].students[0].days[23],mode==='jsonp'?1:0);assert.equal(books[0].students[0].days[24],mode==='jsonp'?1:0);
     if(mode==='preloaded'){
       assert.equal(w.document.querySelector('.profile-data-title'),null);
       assert.match(exported.binding,/^[a-f0-9]{64}$/);
       const f={binding:exported.binding,account:tx.accountHash,teacher:exported.teacherName,scope:['الصف السابع','أ','1','2026-2027'],roster:['101'],dates:['2026-08-23']};
       const local={...tx,importPreview:true,fileMeta:f};
       w.__smartEmisAndroidExport=local;
       await w.pullLiveAttendance(local,[]);assert.equal(calls,3);assert.equal(local.done,1);
       const wrong={...local,accountHash:'b'.repeat(64)};w.__smartEmisAndroidExport=wrong;
       await assert.rejects(w.pullLiveAttendance(wrong,[]));assert.equal(calls,3);assert.equal(wrong.phase,'ATTENDANCE_OTHER_ACCOUNT');
       const empty={...local,fileMeta:{...f,dates:[]}};w.__smartEmisAndroidExport=empty;
       await w.pullLiveAttendance(empty,[]);assert.equal(calls,3);assert.equal(empty.state,'empty');
     }
   }else{
     await assert.rejects(w.pullLiveAttendance(tx,[]));assert.equal(books,null);
     if(['old-banner','empty-unmarked'].includes(mode))assert.equal(tx.done,2);
     if(mode==='expired'||mode==='nochange')assert.equal(calls,0);
     if(mode==='nochange')assert.equal(tx.phase,'ATTENDANCE_PICKER_UNCHANGED');
     if(mode==='jsonp-conflict')assert.equal(tx.phase,'ATTENDANCE_LOOKUP_CONFLICT');
   }
 } finally{w.close();}
}
(async()=>{
 for(const mode of ['ok','preloaded','late','nochange','expired','stale','jsonp','jsonp-conflict','chrome-success','native-change','holiday','banner','old-banner','empty-unmarked'])await run(mode);
 const activity=fs.readFileSync(path.join(dir,'../java/com/smartemispro/app/MainActivity.kt'),'utf8');
 assert.ok(activity.includes('root.addView(attendanceButton)') && activity.includes('web.loadUrl(home.trimEnd(\'/\')+attendancePath)') && !activity.includes('معاينة قارئ الغياب'));
 assert.ok(activity.includes('startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT)') && activity.includes('if(resultCode!=RESULT_OK || uri?.scheme!="content"'));
 assert.ok(activity.includes('previewAttendanceFile(selected,encoded.toString(),request,page)'));
 const labels=['تحديث الصفحة والاشتراك','سحب العلامات','رفع العلامات','سحب الغياب','رفع الغياب','سجل السحب والرفع'];
 const screen=activity.slice(activity.indexOf('refreshButton = Button(this)'));
 const positions=labels.map(label=>screen.indexOf('text = "'+label+'"')>=0?screen.indexOf('text = "'+label+'"'):screen.indexOf('text="'+label+'"'));
 assert.ok(positions.every((p,i)=>p>=0 && (i===0 || p>positions[i-1])),positions);
 assert.ok(!screen.includes('تشخيص صفحة الغياب')&&!screen.includes('معاينة قارئ الغياب'));
 assert.equal((activity.match(/resetLicense\(keepAttendanceOpening = attendanceAccount != null && onAttendancePage\(/g)||[]).length,2);
 assert.ok(activity.includes('finishExport(keepAttendanceOpening = keepAttendanceOpening)'));
 assert.ok(activity.includes('if (!keepAttendanceOpening) { attendanceAccount = null; attendanceFile = null; selectedWorkbookBytes=null; selectedWorkbookMeta=null }'));
 assert.ok(activity.includes('if(activeLicense && expected==email && onAttendancePage(web.url)) startAttendance()'));
 assert.ok(activity.includes('showBatchProgress(label+counts,done,total)'));
 console.log('Preselected grade/section and populated roster; all-present days, stale request and login redirect passed. Native launch wiring checked in source.');
})().catch(e=>{console.error(e);process.exitCode=1});
