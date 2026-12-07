const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {JSDOM}=require('jsdom');
const w=new JSDOM('',{runScripts:'outside-only'}).window;
const dir=path.join(__dirname,'../app/src/main/assets');
w.JSZip=require(path.join(dir,'jszip.min.js'));
for(const file of ['attendance-export.js','attendance-workbook.js']) w.eval(fs.readFileSync(path.join(dir,file),'utf8'));
const {group,dates,preview}=w.AttendanceWorkbook;
const base={grade:'7',section:'A',period:'1',academicYear:'2026-2027',date:'2026-08-31'};
function snapshot(date,section,code){
  const requested={...base,date,section};
  return {requested,confirmed:{...requested},rows:[{studentId:'001',name:'Fixture',code}]};
}
(async()=>{
 const days=[snapshot(base.date,'A',0),snapshot('2026-09-01','A',1),snapshot('2026-09-01','B',2)];
 assert.equal(dates('day','2026-08-31').length,1);
 assert.equal(dates('month','2026-08').length,22);
 assert.equal(dates('semester1','2026-08-23','2027-01-04')[0],'2026-08-23');
 for(const field of Object.keys(base)) assert.throws(()=>group([{...days[0],confirmed:{...base,[field]:'old'}}]));
 assert.throws(()=>group([days[0],days[0]]));
 assert.throws(()=>group([{...days[0],rows:[...days[0].rows,...days[0].rows]}]));
 const holiday={...base,date:'2026-08-25'};
 assert.throws(()=>group([{requested:holiday,confirmed:holiday,rows:[],holiday:true}]));
 const books=group([...days,{requested:holiday,confirmed:{...holiday,holiday:true},rows:[],holiday:true}]);
 assert.equal(books.length,3);
 const {bytes}=await w.SmartEmisAttendanceExcel.exportAttendanceWorkbook({books,teacherName:"Fixture teacher"},fs.readFileSync(path.join(dir,'attendance.xlsx')));
 assert.equal((await preview(bytes,books)).length,0);
 const zip=await w.JSZip.loadAsync(bytes);
 const holidayXml=await zip.file('xl/worksheets/sheet1.xml').async('string');
 assert.equal(new w.DOMParser().parseFromString(holidayXml,'application/xml').querySelector('[r="AA2"]').textContent,'عطلة رسمية');
 async function edit(sheet,ref,value){
   const file='xl/worksheets/sheet'+sheet+'.xml';
   const doc=new w.DOMParser().parseFromString(await zip.file(file).async('string'),'application/xml');
   const cell=doc.querySelector('[r="'+ref+'"]');
   cell.removeAttribute('t');cell.textContent='';
   if(value!==''){const v=doc.createElementNS(cell.namespaceURI,'v');v.textContent=value;cell.append(v);}
   zip.file(file,new w.XMLSerializer().serializeToString(doc));
 }
 await edit(1,'AG4','2');await edit(2,'C4','');await edit(3,'C4','0');
 async function renderedPlan(input, snapshot) {
   const win=new JSDOM('<p id="status"></p><p id="reason"></p><ol id="changes"></ol>',{runScripts:'outside-only'}).window;
   win.TextDecoder=TextDecoder;
   win.AttendanceWorkbook={preview:(bytes,books,identity)=>preview(Buffer.from(bytes),books,identity)};
   const code=fs.readFileSync(path.join(dir,'attendance-file-review.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1]
     .replace('SNAPSHOT_BASE64',Buffer.from(JSON.stringify(snapshot)).toString('base64')).replace('FILE_BASE64',Buffer.from(input).toString('base64'));
   await win.eval(code);
   const count=win.approvedAttendancePlan?.changes.length||0;
   win.close();return count;
 }
 const renderContext={books,teacher:'Fixture teacher',locked:[]};
 assert.equal(await renderedPlan(bytes,renderContext),0);
 assert.equal(await renderedPlan(bytes,{...renderContext,teacher:'Other teacher'}),0);
 assert.equal(await renderedPlan(await zip.generateAsync({type:'uint8array'}),renderContext),2);
 const reviewed=await zip.generateAsync({type:'uint8array'});
 assert.equal((await preview(reviewed,books,{teacher:'Fixture teacher',locked:['2026-09-01']})).length,1);
 await assert.rejects(preview(reviewed,books,{teacher:'Other teacher',locked:[]}));
 const changes=await preview(await zip.generateAsync({type:'uint8array'}),books);
 assert.deepEqual(Array.from(changes,x=>[x.date,x.section,x.studentId,x.before,x.after]),[['2026-08-31','A','001',0,2],['2026-09-01','B','001',2,0]]);
 await edit(2,'C4','2');await edit(3,'C4','1');
 assert.equal((await preview(await zip.generateAsync({type:'uint8array'}),books)).at(-1).after,1);
 await edit(1,'AA4','1');
 await assert.rejects(preview(await zip.generateAsync({type:'uint8array'}),books));
 await edit(1,'AA4','');
 await edit(2,'D4','1');
 await assert.rejects(preview(await zip.generateAsync({type:'uint8array'}),books));
 console.log('Verified three monthly sheets, explicit presence, blank no-change, all statuses, and rejected mixed contexts, unknown days and duplicates.');
})().catch(err=>{console.error(err);process.exitCode=1;});
