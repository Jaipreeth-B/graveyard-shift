function readiness(){
const r=readinessData
const tests=p=>p.tests?.passing??(p.name==='moment'?'3,944 (separate baseline)':'Not recorded')
openBox('Tonight · Queue and readiness',
'<div class="mini">Seven projects · 117 eligible findings at last check</div>'+
'<p>Projects now rotate after each completed attempt. Interrupted work resumes on its original project.</p>'+
'<div class="detail">'+r.projects.map(p=>'<div><small>'+p.name+'</small><b>'+p.supported+' findings</b><small>Fresh baseline · '+p.sha.slice(0,10)+'</small></div>').join('')+'</div>'+
'<h3 style="margin-top:18px">Pilot verification</h3>'+
r.pilots.map(p=>'<div class="box" style="padding:14px;margin:12px 0"><h3>'+p.name+' · '+(p.proven?'Verified':'Held')+'</h3><p>'+p.label+' · '+tests(p)+' tests</p><p>'+(p.mutation?p.mutation.killed+'/'+p.mutation.total+' direct faults caught':'No complete mutation proof')+' · Gate '+(p.gate??'not reached')+'</p><details><summary>Evidence</summary><code style="overflow-wrap:anywhere">'+(p.analysis??p.reason)+'</code></details></div>').join('')+
'<p>Math.js now selects tests by coverage for mutation testing. Its full test gate still uses the original runner.</p>'+
'<h3>Held fixes revisited</h3><p>'+r.held.map(h=>h.id+' · '+h.statuses.Killed+' faults caught').join('<br>')+'</p>'+
'<p>These review-only tests passed on the parent and candidate, and caught the intended faults. The historical holds remain unchanged.</p>'+
'<h3>Day.js timezone repair</h3><p>All 795 tests across 93 suites pass. Repeated autumn hours now resolve to the earlier valid instant in both summer and winter. The old test exclusion has been removed.</p>'+
'<h3>Provider availability</h3><p>PapaParse generation encountered a provider limit. A later lightweight request passed. Remaining usage is unknown. Its deterministic fixture is labelled separately.</p>'+
'<p>No overnight run has started. The new public forks contain the upstream projects. Pilot patches remain in isolated local copies.</p>')
}
for(const anchor of ['#chapters','.more']){
const b=document.createElement('button')
b.className='btn primary';b.textContent='Tonight’s queue ↗';b.style.margin='8px'
b.onclick=()=>{playing=false;refreshGame();readiness()}
$(anchor).after(b)
}
