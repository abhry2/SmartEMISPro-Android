const attendancePath='/Student/Attendance/AddAttendanceToMyStudents';
async function collectAttendanceMonths(days, sections, pageFactory, progress, workers=2) {
  const months=new Map();
  if(!days.length || !sections.length || new Set(days).size!==days.length ||
     new Set(sections).size!==sections.length || ![1,2,3].includes(workers)) throw Error('فترة غير صالحة');
  for(const date of days){
    const month=date.slice(0,7);
    if(!months.has(month))months.set(month,[]);
    months.get(month).push(date);
  }
  const queue=[...months.values()], results=new Map();
  let stopped=false;
  async function worker(){
    const page=pageFactory();
    try{
      while(!stopped && queue.length){
        const month=queue.shift();
        for(const date of month) for(const section of sections){
          if(stopped)return;
          const reply=await page.read(date,section);
          if(stopped)return;
          if(reply.confirmed.date!==date || reply.confirmed.section!==section ||
             ['grade','section','date','period','academicYear'].some(k=>!reply.confirmed[k] || reply.confirmed[k]!==reply.requested[k])) throw Error('اختلف سياق الرد');
          results.set(JSON.stringify([date,section]),reply);
          progress(results.size,days.length*sections.length,reply);
        }
      }
    } catch(error){stopped=true;throw error;} finally {page.close();}
  }
  const finished=await Promise.allSettled(Array.from({length:Math.min(workers,queue.length)},worker));
  const failed=finished.find(x=>x.status==='rejected');
  if(failed)throw failed.reason;
  if(results.size!==days.length*sections.length)throw Error('فترة غير مكتملة');
  return days.flatMap(d=>sections.map(s=>results.get(JSON.stringify([d,s]))));
}

// Each supplied page owns its picker and lookup observer. The training transport
// produces the same request dates and response fields as the extension.
function readAttendanceDay(page,requested){
  const endpoint='/lookup/sectionstudentattendancegradeleader';
  const formatted=requested.date.split('-').reverse().join('/');
  return new Promise((resolve,reject)=>{
    let sent=null, remove=()=>{};
    const normalized=page.normalizeDate|| (value=>value);
    const timer=setTimeout(()=>finish(Error('انتهت مهلة تحميل اليوم')),page.timeoutMs||6000);
    function finish(error,reply){ clearTimeout(timer);remove();if(error)reject(error);else resolve(reply); }
    remove=page.observe((phase,token,request,body)=>{
      if(request.path.toLowerCase()!==endpoint || request.date!==formatted || request.dateTo!==formatted)return;
      if(phase==='send'){sent=token;return;}
      if(!sent || sent!==token)return;
      try{
        const confirmed=page.confirm(token);
        if(!confirmed || page.path!==attendancePath || normalized(page.from.value)!==formatted || normalized(page.to.value)!==formatted ||
          Object.keys(requested).some(k=>requested[k]!==confirmed[k]))throw Error('تعذر إثبات سياق اليوم');
        if(confirmed.holiday===true && body?.holiday===true){
          finish(null,{requested,confirmed,rows:[],holiday:true});
          return;
        }
        if(!Array.isArray(body?.Data)||!body.Data.length || ![0,1].includes(body.Message))throw Error('رد غير مكتمل');
        const rows=body.Data.map(r=>{
          if(r.Section!==requested.section || ![true,false,0,1].includes(r.HasRecord))throw Error('سجل غير مؤكد');
          const code=r.HasRecord ? ({2:1,3:2})[r.ReasonId] : 0;
          if(code===undefined || !/^\d+$/.test(String(r.ID)))throw Error('حالة غير معروفة');
          return {studentId:String(r.ID),name:String(r.Name||''),code};
        });
        finish(null,{requested,confirmed,rows,writable:body.writable===true});
      }catch(e){finish(e);}
    });
    try{
      if(page.path!==attendancePath)throw Error('صفحة غير معتمدة');
      page.to.value=formatted;
      const same=normalized(page.from.value)===formatted;
      page.setDate(requested.date);
      if(same)page.changeDate();
    }catch(e){finish(e);}
  });
}

function attendanceTrainingPage(scope){
  const doc=document.implementation.createHTMLDocument('');
  doc.body.innerHTML='<input id="LeaveFrom"><input id="LeaveTo">';
  let listener=null, context=null, pending=null, selected='';
  const page={path:attendancePath,from:doc.querySelector('#LeaveFrom'),to:doc.querySelector('#LeaveTo'),
    observe(fn){listener=fn;return ()=>{listener=null;};},
    confirm(token){return token===pending ? {...context} : null;},
    setDate(iso){const changed=selected!==iso;selected=iso;page.from.value=iso.split('-').reverse().join('/');if(changed)page.changeDate();},
    changeDate(){
      const token={},snapshot={...context},request={path:'/lookup/SectionStudentAttendanceGradeLeader',date:page.from.value,dateTo:page.to.value};
      pending=token;listener('send',token,request);
      const code=Number(selected.slice(-2))%3;
      setTimeout(()=>listener?.('success',token,request,{Message:0,Data:[{ID:'001',Name:'طالب وهمي',Section:snapshot.section,HasRecord:code!==0,ReasonId:code+1}]}),0);
    },
    read(date,section){context={...scope,date,section};return readAttendanceDay(page,{...context});},
    close(){listener=null;pending=null;}
  };
  return page;
}
