const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{JSDOM}=require('jsdom');
const assets=path.join(__dirname,'../app/src/main/assets'), src=n=>fs.readFileSync(path.join(assets,n),'utf8');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'attendance-xlsx-'));
const w=new JSDOM('',{runScripts:'outside-only'}).window;
w.JSZip=require(path.join(assets,'jszip.min.js'));
for(const f of ['attendance-export.js','attendance-workbook.js'])w.eval(src(f));
(async()=>{
 const dates=w.AttendanceWorkbook.dates('semester1','2026-09-01','2027-01-04');
 const days=dates.map(date=>{
   const ctx={academicYear:'2026-2027',period:'1',grade:'الصف السابع',section:'الشعبة ب',date};
   const holiday=date==='2026-09-02';
   return {requested:ctx,confirmed:{...ctx,holiday},holiday,rows:holiday?[]:[{studentId:'001',name:'Fixture',code:date.endsWith('-01')?1:0}]};
 });
 const books=w.AttendanceWorkbook.group(days);
 const identity={teacher:'Fixture',account:'a'.repeat(64),binding:'b'.repeat(64),locked:[]};
 const {bytes}=await w.SmartEmisAttendanceExcel.exportAttendanceWorkbook({...identity,teacherName:identity.teacher,books},fs.readFileSync(path.join(assets,'attendance.xlsx')));
 const file=path.join(tmp,'fixture.xlsx');fs.writeFileSync(file,bytes);
 async function inspect(){
   const b=fs.readFileSync(file);
   const m=await w.AttendanceWorkbook.preview(b,[],null,true);assert.equal(m.binding,identity.binding);
   return w.AttendanceWorkbook.preview(b,books,identity);
 }
 assert.equal((await inspect()).length,0);
 function rewrite(value){
   execFileSync('python',['-c',"import openpyxl,sys,json; p=sys.argv[1]; w=openpyxl.load_workbook(p); s=w.active; assert s['D4'].value is None; s['C4']=json.loads(sys.argv[2]); w.save(p)",file,JSON.stringify(value)]);
 }
 for(const value of [0,'0',2,null]){
   rewrite(value);const changes=await inspect();assert.equal(changes.length,value===null?0:1);
   if(changes.length)assert.equal(changes[0].after,Number(value));
 }
 rewrite('bad');await assert.rejects(inspect(),e=>e.message==='CELL' && e.ref==='C4' && !!e.sheet);
 console.log('Five-month live exporter/template round-trip and openpyxl rewrites passed.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{w.close();fs.rmSync(tmp,{recursive:true,force:true})});
