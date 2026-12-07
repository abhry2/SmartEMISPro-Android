// Offline training model. All form events stay inside a detached document.
function trainingSession(books, load, store) {
  const key = row => JSON.stringify([row.academicYear,row.period,row.grade,row.section,row.date]);
  const original = new Map();
  for (const b of books) for (const s of b.students) for (const [day,code] of Object.entries(s.days)) {
    const date=[b.year,String(b.month).padStart(2,'0'),day.padStart(2,'0')].join('-');
    original.set(key({...b,date})+s.studentId,code);
  }
  let running=false;
  function read(row,state) {
    const id=key(row)+row.studentId;
    if (!original.has(id)) throw Error('هوية السجل غير مطابقة');
    return state.values[id] ?? original.get(id);
  }
  function submit(group,state) {
    const doc=document.implementation.createHTMLDocument('');
    doc.body.innerHTML='<form id="xForm" action="/Student/Attendance/AddTeacher"><input id="LeaveFrom"><input id="LeaveTo"><div id="searchable1"></div><input id="ss"><button id="btn">تأكيد</button></form>';
    const form=doc.forms[0], date=group[0].date.split('-').reverse().join('/');
    form.querySelector('#LeaveFrom').value=form.querySelector('#LeaveTo').value=date;
    for(const row of group){
      const input=doc.createElement('input');
      input.type='checkbox';input.checked=true;input.className='check-item';input.name='ArrayID';input.value=row.studentId;
      form.querySelector('#searchable1').append(input);
    }
    form.querySelector('#ss').value=group.map(r=>r.after+1).join(',');
    let accepted=false;
    form.addEventListener('submit',event=>{
      event.preventDefault();
      const ids=[...form.querySelectorAll('.check-item:checked')].map(input=>input.value);
      const reasons=form.querySelector('#ss').value.split(',');
      if(form.getAttribute('action')!=='/Student/Attendance/AddTeacher' || form.querySelector('#LeaveFrom').value!==date ||
         form.querySelector('#LeaveTo').value!==date || ids.length!==group.length || reasons.length!==ids.length) return;
      if(!group.every((r,i)=>ids[i]===r.studentId && Number(reasons[i])===r.after+1 && read(r,state)===r.before)) return;
      for(const row of group) state.values[key(row)+row.studentId]=row.after;
      store(state);
      accepted=true;
    },{once:true});
    form.querySelector('#btn').click();
    if(!accepted) throw Error('تعذّر تأكيد الحفظ');
  }
  function apply(changes,approved) {
    if(!approved || running) throw Error('يلزم تأكيد الخطة');
    running=true;
    try {
      const groups=new Map(), ids=new Set();
      for(const row of changes){
        const id=key(row)+row.studentId;
        if(ids.has(id)||![0,1,2].includes(row.before)||![0,1,2].includes(row.after)||row.before===row.after) throw Error('خطة غير صالحة');
        read(row,load()); ids.add(id);
        if(!groups.has(key(row))) groups.set(key(row),[]);
        groups.get(key(row)).push(row);
      }
      for(const group of groups.values()){
        const state=load(), ticket=JSON.stringify(group);
        if(group.every(r=>read(r,state)===r.after)) {
          if(state.pending===ticket){ state.pending=null;store(state); }
          continue;
        }
        if(state.pending || !group.every(r=>read(r,state)===r.before)) throw Error('حفظ سابق غير مؤكد أو تغيرت الحالة');
        state.pending=ticket;store(state);
        submit(group,state);
        const fresh=load();
        if(fresh.pending!==ticket || !group.every(r=>read(r,fresh)===r.after)) throw Error('تعذرت إعادة القراءة');
        fresh.pending=null;store(fresh);
      }
      // Reconcile a committed group if interruption happened after model write.
      const fresh=load();
      if(fresh.pending){
        const group=[...groups.values()].find(g=>JSON.stringify(g)===fresh.pending);
        if(!group || !group.every(r=>read(r,fresh)===r.after)) throw Error('حفظ سابق غير مؤكد');
        fresh.pending=null;store(fresh);
      }
      return groups.size;
    } finally {running=false;}
  }
  return {apply,read:row=>read(row,load())};
}
