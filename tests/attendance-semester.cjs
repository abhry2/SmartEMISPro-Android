const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {JSDOM}=require('jsdom');
const dir=path.join(__dirname,'../app/src/main/assets'), asset=f=>fs.readFileSync(path.join(dir,f),'utf8');
const template=fs.readFileSync(path.join(dir,'attendance.xlsx')).toString('base64');
const w=new JSDOM(asset('attendance-preview.html').replace('ATTENDANCE_TEMPLATE_BASE64',template),{runScripts:'outside-only'}).window;
w.setImmediate=setImmediate;
const deadline=setTimeout(()=>{console.error('Semester test timed out');process.exit(1)},120000);
w.eval(asset('jszip.min.js'));
let ledger='{"values":{},"pending":null}', file;
w.TrainingFiles={state:()=>ledger,record:s=>{ledger=s;return true},save:s=>file=s,open:()=>{}};
for(const f of ['attendance-read.js','attendance-export.js','attendance-workbook.js','attendance-training.js','attendance-months.js']) w.eval(asset(f));
w.eval(w.document.querySelector('script').textContent);
const get=id=>w.document.getElementById(id);
(async()=>{
 await get('make').onclick();
 assert.match(get('report').textContent,/الأوراق الشهرية: 12/);
 get('export').click();
 const zip=await w.JSZip.loadAsync(file,{base64:true});
 for(const index of [1,2,11,12]){
   const name='xl/worksheets/sheet'+index+'.xml';
   const doc=new w.DOMParser().parseFromString(await zip.file(name).async('string'),'application/xml');
   const entries=[...doc.querySelectorAll('c')].filter(c=>/^(?:[C-Z]|A[A-G])4$/.test(c.getAttribute('r')) && c.querySelector('v'));
   const cell=entries[0].querySelector('v');
   cell.textContent=String((Number(cell.textContent)+1)%3);
   entries[1]?.replaceChildren();
   zip.file(name,new w.XMLSerializer().serializeToString(doc));
 }
 await w.importTraining(await zip.generateAsync({type:'base64'}));
 assert.equal(get('apply').disabled,false);
 assert.match(get('report').textContent,/4$/);
 get('apply').click();
 assert.match(get('report').textContent,/4$/);
 assert.equal(Object.keys(JSON.parse(ledger).values).length,4);
 assert.equal(JSON.parse(ledger).pending,null);
 const changes=w.eval("Object.keys(JSON.parse(TrainingFiles.state()).values).length");
 assert.equal(changes,4);
 const ctx={grade:'7',section:'A',period:'1',academicYear:'2026-2027',date:'2026-08-23'};
 const rows=[{...ctx,studentId:'1',before:0,after:1},{...ctx,date:'2026-08-24',studentId:'1',before:0,after:2}];
 const books=w.AttendanceWorkbook.group(rows.map(r=>({requested:r,confirmed:r,rows:[{studentId:r.studentId,code:0}]})));
 function interrupted(at){
   let state='{"values":{},"pending":null}',writes=0, commits=0;
   const load=()=>JSON.parse(state);
   const store=s=>{if(++writes===at)throw Error('interrupted');if(Object.keys(s.values).length>Object.keys(load().values).length)commits++;state=JSON.stringify(s)};
   const session=w.trainingSession(books,load,store);
   assert.throws(()=>session.apply(rows,false));
   assert.throws(()=>session.apply(rows,true));
   const resumed=w.trainingSession(books,load,store);
   if(at===2){assert.throws(()=>resumed.apply(rows,true));assert.equal(commits,0);}
   else {resumed.apply(rows,true);resumed.apply(rows,true);assert.equal(commits,2);}
 }
 interrupted(2);interrupted(3);
 console.log('Full semester UI, two sections, twelve monthly sheets, file bridge round trip, four groups, one approval, interrupted commit and no replay passed.');
 clearTimeout(deadline);w.close();
})().catch(e=>{console.error(e);process.exitCode=1;clearTimeout(deadline);w.close()});
