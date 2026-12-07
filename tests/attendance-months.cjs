const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const w=new JSDOM('',{runScripts:'outside-only'}).window;
const dir=path.join(__dirname,'../app/src/main/assets');
for(const f of ['attendance-workbook.js','attendance-months.js'])w.eval(fs.readFileSync(path.join(dir,f),'utf8'));
const days=w.AttendanceWorkbook.dates('semester1','2026-08-23','2027-01-04');
const scope={grade:'7',period:'1',academicYear:'2026-2027'};
async function run(workers,fail){
 let opened=0,closed=0,active=0,peak=0,progress=0;
 const owners=new Map();
 const factory=()=>{
   const page=w.attendanceTrainingPage(scope),id=++opened;
   return {async read(d,s){
     const month=d.slice(0,7);if(!owners.has(month))owners.set(month,id);
     assert.equal(owners.get(month),id);
     peak=Math.max(peak,++active);
     try{
       if(fail && d==='2026-10-01')throw Error('fixture failed');
       return await page.read(d,s);
     }finally{active--;}
   },close(){closed++;page.close();}};
 };
 const work=w.collectAttendanceMonths(days,['A','B'],factory,(done,total)=>{assert.equal(++progress,done);assert.equal(total,days.length*2);},workers);
 if(fail)await assert.rejects(work,/fixture failed/);
 else {
   const result=await work;
   assert.equal(result.length,days.length*2);
   assert.equal(owners.size,6);
   assert.equal(w.AttendanceWorkbook.group(result).length,12);
 }
 assert.equal(opened,workers);assert.equal(closed,workers);assert.equal(peak,workers);
}
(async()=>{
 await run(2,false);await run(3,false);await run(2,true);
 console.log(days.length+' days; isolated 2 and 3 page pools, single owner per month, failure without partial result passed');
 w.close();
})().catch(e=>{console.error(e);process.exitCode=1;w.close()});
