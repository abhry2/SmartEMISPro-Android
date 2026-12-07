function submitAttendanceForm(job, reply, scopeValid, beforeMutation=()=>{}) {
  const reject=()=>{throw Error('لم يتأكد نموذج حفظ الغياب');};
  const form=document.querySelector('form#xForm');
  if(!form || form.method.toLowerCase()!=='post' || new URL(form.action).href!=='https://emis.unrwa.org/Student/Attendance/AddTeacher')reject();
  const date=job.date.split('-').reverse().join('/');
  const valid=()=>scopeValid() && form.isConnected && document.querySelector('#LeaveFrom')?.value===date && form.querySelector('#LeaveTo')?.value===date;
  const enabled=e=>e && !e.disabled;
  const button=form.querySelector('button#btn');
  if(!valid() || !enabled(button) || typeof window.UpdateValues!=='function')reject();
  const map=new Map(reply.rows.map(r=>[r.studentId,r]));
  const targets=new Map(job.rows.map(r=>[r.studentId,r]));
  if(!targets.size || targets.size!==job.rows.length || !reply.writable || reply.holiday)reject();
  function field(r){
    const rows=[...form.querySelectorAll('#searchable1 tr')].filter(tr=>[...tr.querySelectorAll('a')].some(a=>a.origin===location.origin && a.pathname.replace(/\/$/,'')==='/Student/Home/StudentProfile/'+r.studentId));
    const checks=rows.length===1 ? rows[0].querySelectorAll('input.check-item[name="ArrayID"]') : [];
    const sels=rows.length===1 ? rows[0].querySelectorAll('select.ArrayReason') : [];
    if(checks.length!==1 || sels.length!==1 || !enabled(checks[0]) || !enabled(sels[0]) || checks[0].value!==r.studentId)reject();
    return [checks[0],sels[0]];
  }
  for(const r of job.rows){
    const [check,sel]=field(r);
    if(![0,1,2].includes(r.after)||!map.has(r.studentId)||map.get(r.studentId).code!==r.before||Number(sel.value)!==r.before+1)reject();
    if(![...sel.options].some(o=>!o.disabled&&o.value===String(r.after+1)))reject();
  }
  const checked=()=>[...form.querySelectorAll('input[name="ArrayID"]:checked')].filter(enabled);
  if(checked().some(c=>!targets.has(c.value)))reject();
  beforeMutation();
  function setReason(sel,r){window.jQuery(sel).val(String(r.after+1)).trigger('input').trigger('change');}
  for(const r of job.rows){
    if(!valid())reject();
    let [check,sel]=field(r);
    setReason(sel,r);
    [check,sel]=field(r);
    if(!check.checked){check.click();setReason(field(r)[1],r);}
  }
  if(!valid())reject();
  window.UpdateValues();
  const selected=checked(),reasons=String(form.querySelector('#ss')?.value||'').split(',');
  if(selected.length!==targets.size||new Set(selected.map(c=>c.value)).size!==targets.size||reasons.length!==targets.size)reject();
  for(const [i,c] of selected.entries()){
    const r=targets.get(c.value);
    if(!r || field(r)[0]!==c || field(r)[1].value!==String(r.after+1) || reasons[i]!==String(r.after+1))reject();
  }
  if(!valid()||!enabled(button))reject();
  button.click();
}
