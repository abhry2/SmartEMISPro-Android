const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), {JSDOM}=require('jsdom');
const script=fs.readFileSync(path.join(__dirname,'../app/src/main/assets/attendance-diagnostic.js'),'utf8');
const w=new JSDOM('<select id="Grades"><option>7</select><select id="Section"><option>A<option>B</select><input id="LeaveFrom" value="05/12/2026">',{url:'https://emis.unrwa.org/Student/Attendance/Fixture',runScripts:'outside-only'}).window;
const hooks=new Map();
w.jQuery=()=>({on:(k,v)=>hooks.set(k,v),off:()=>hooks.clear()});
const check=()=>JSON.parse(JSON.stringify(w.eval(script)));
const start=()=>assert.deepEqual(check(),{code:'ARMED'});
const field=id=>w.document.getElementById(id);
function request(date){
 const xhr={}, settings={url:'/lookup/SectionStudentAttendanceGradeLeader',data:{date,dateTo:date}};
 hooks.get('ajaxSend.smartAttendanceDiag')(null,xhr,settings);
 return count=>hooks.get('ajaxSuccess.smartAttendanceDiag')(null,xhr,settings,{Data:Array(count).fill({ID:'private',Name:'private'})});
}
start();
const late=request('05/12/2026');
field('Section').value='B';field('Section').dispatchEvent(new w.Event('change'));
field('LeaveFrom').value='06/12/2026';field('LeaveFrom').dispatchEvent(new w.Event('input'));
request('06/12/2026')(2);late(10);
assert.deepEqual(check(),{code:'DATE_MATCH',count:2,gradeControl:true,sectionControl:true});
assert.equal(hooks.size,0);
start();request('05/12/2026')(3);assert.deepEqual(check(),{code:'DATE'});
start();request('06/12/2026')(3);field('Section').value='A';assert.deepEqual(check(),{code:'CHANGED'});
start();const stale=request('06/12/2026');request('06/12/2026');stale(10);assert.deepEqual(check(),{code:'WAIT'});
w.close();
console.log('Delayed and superseded replies, section changes, date mismatch, cleanup and sanitized result passed.');
